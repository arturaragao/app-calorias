// views/micros-ui.js — tabela de micronutrientes (detalhe do dia e médias do Progresso).
// Ordem de prioridade: impresso no rótulo/tabela nativa > equivalente TBCA/TACO > estimativa por IA.

import { MICROS, refMicro, somarMicros } from '../micros.js';
import {
  sugerirEquivalentes,
  escolherEquivalenteAuto,
  SCORE_MIN_AUTO,
  montarRegistroEquivalente,
  escalarMicrosPorMacros,
  rotuloOrigemEq,
  resolverMicrosComOrigem,
  precisaEquivalente,
  aplicarEquivalenteNoAlimento,
  lerEquivalentesKv,
  salvarEquivalenteKv,
  salvarEquivalentesEmLoteKv,
  chaveEquivalenteItem,
  obterRegistroEquivalente,
  temMicros,
} from '../micros.js';
import { syncInicialPronto } from '../sync-rede.js';
import { buscar, carregarBase } from '../foods.js';
import { escolherEquivalenteIA, motorIA } from '../ia.js';
import { salvarAlimento, catalogo } from '../custom.js';
import { db } from '../db.js';
import { ic } from '../icones.js';
import { estado } from '../state.js';
import { idadePerfil } from './onboarding.js';
import { abrirFolha, fecharFolha, aviso, esc, vibrar } from '../ui.js';
import { fmtKcal, fmtG, fmtNum } from '../utils.js';

const fmt = (v, un) => fmtNum(v >= 100 ? Math.round(v) : v >= 10 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100) + ' ' + un;

/** Monta os selos curtos de origem para o resumo/totais do dia. */
export function textoTagOrigensMicros(temEquivalente, temEstimativa) {
  if (temEquivalente && temEstimativa) return 'inclui equivalentes/estimativas';
  if (temEquivalente) return 'inclui equivalentes';
  if (temEstimativa) return 'inclui estimativas';
  return '';
}

/**
 * itens: itens do diário; dias: nº de dias para a média (1 = um dia);
 * base: base de alimentos (para itens antigos sem snapshot);
 * eqMapa: mapa opcional de `kv/equivalentesMicros`.
 */
export function tabelaMicros(itens, dias = 1, base = null, eqMapa = null) {
  const micDe = (it) => it.por100?.mic || (it.foodId && base?.porId.get(it.foodId)?.mic) || null;
  const micEstDe = (it) => it.por100?.micEstimado || (it.foodId && base?.porId.get(it.foodId)?.microsEstimados) || null;
  const eqRegDe = (it) => obterRegistroEquivalente(it, eqMapa, base);
  const micEqDe = (it) => eqRegDe(it)?.micEq || null;

  const { tot, equivalentes, estimados, temEquivalente, temEstimativa, fontesEq, cobertura } = somarMicros(
    itens, micDe, micEstDe, micEqDe, eqRegDe,
  );
  if (!cobertura) return '';
  const p = estado.perfil || {};
  const idade = idadePerfil(p) || 30;
  const tagResumo = textoTagOrigensMicros(temEquivalente, temEstimativa);
  const seloTag = temEquivalente && temEstimativa
    ? `<span class="micro-eq-tag">${ic('layers', 'p')} ${tagResumo}</span>`
    : temEquivalente
      ? `<span class="micro-eq-tag">${ic('layers', 'p')} ${tagResumo}</span>`
      : temEstimativa
        ? `<span class="micro-est-tag">${ic('sparkles', 'p')} ${tagResumo}</span>`
        : '';

  const fontesTxt = fontesEq.length
    ? ` Equivalentes usados: ${fontesEq.slice(0, 4).map((f) => `da ${esc(f.fonte === 'TACO' ? 'TACO' : 'TBCA')}: ${esc(f.nome)}`).join('; ')}${fontesEq.length > 4 ? ` e mais ${fontesEq.length - 4}` : ''}.`
    : '';

  return `<details class="micros"><summary>Micronutrientes${dias > 1 ? ' (média por dia)' : ''}${seloTag ? ` ${seloTag}` : ''}</summary>
    ${(temEquivalente || temEstimativa) ? `<div class="micro-leg-orig">
      <span class="micro-imp-tag">${ic('circle-check', 'p')} Impresso/nativo</span>
      ${temEquivalente ? `<span class="micro-eq-tag">${ic('layers', 'p')} Equivalente TBCA/TACO</span>` : ''}
      ${temEstimativa ? `<span class="micro-est-tag">${ic('sparkles', 'p')} Estimado por IA</span>` : ''}
    </div>` : ''}
    <table class="tabela num"><tr><th>Nutriente</th><th>${dias > 1 ? 'Média' : 'Consumido'}</th><th>Referência</th><th>%</th></tr>
    ${MICROS.map((m) => {
      const v = tot[m[0]] / dias, ref = refMicro(m, p.sexo, idade);
      const pct = ref ? Math.round((v / ref) * 100) : null;
      const temEq = equivalentes[m[0]] > 0;
      const temEst = estimados[m[0]] > 0;
      const clsRow = temEst ? 'micro-est-row' : temEq ? 'micro-eq-row' : '';
      const icos = `${temEq ? ` <span class="micro-eq-ico" title="Inclui equivalente TBCA/TACO">${ic('layers', 'p')}</span>` : ''}${temEst ? ` <span class="micro-est-ico" title="Inclui estimativa por IA">${ic('sparkles', 'p')}</span>` : ''}`;
      return `<tr class="${clsRow}"><td>${m[1]}${icos}</td><td><b>${fmt(v, m[2])}</b></td><td>${ref ? fmt(ref, m[2]) : '—'}</td>
        <td class="${pct != null && pct < 70 ? 'baixo' : ''}">${pct != null ? pct + '%' : ''}</td></tr>`;
    }).join('')}</table>
    <p class="mudo">Prioridade: impresso no rótulo &gt; equivalente TBCA/TACO &gt; estimativa por IA. ${fmtNum(Math.round(cobertura * 100))}% das calorias vêm de alimentos com dados.${fontesTxt}${temEstimativa ? ' Estimativas por IA completam apenas campos ainda vazios.' : ''} “Tr” (traço) conta como 0. Referência: DRI (IOM/NASEM) para ${p.sexo === 'F' ? 'mulheres' : 'homens'} adultos.</p></details>`;
}

// ---------- Seletor de equivalente TBCA/TACO e Completar micronutrientes ----------


const fmtMic = (v, un) => fmtNum(v >= 100 ? Math.round(v) : v >= 10 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100) + ' ' + un;

/** Renderiza a prévia compacta dos micronutrientes de um equivalente escalado para o produto. */
export function previaEquivalenteHtml(eqFood, produto = {}) {
  if (!eqFood?.mic) return '';
  const { mic, resumoEscala } = escalarMicrosPorMacros(eqFood, produto);
  const entradas = MICROS.filter(([k]) => mic[k] != null && mic[k] > 0);
  if (!entradas.length) return '';
  const origemTxt = rotuloOrigemEq(eqFood);
  return `<div class="eq-previa">
    <div class="eq-head"><span class="micro-eq-tag">${ic('layers', 'p')} ${esc(origemTxt)}</span></div>
    <ul class="eq-previa-grid">${entradas.slice(0, 8).map(([k, nome, un]) =>
      `<li><span>${esc(nome)}</span><b>${fmtMic(mic[k], un)}</b></li>`).join('')}</ul>
    <p class="eq-nota-escala">Valores por 100 g${resumoEscala.length ? ` · ajustado por ${esc(resumoEscala.join(', '))}` : ' · escala 1:1'}. Dados impressos no rótulo sempre vencem.</p>
  </div>`;
}

/**
 * Bloco para o detalhe do alimento mostrando a origem individual de cada micronutriente:
 * impresso no rótulo/nativo > da TBCA/TACO: <nome> > estimado por IA.
 */
export function blocoOrigemMicrosHtml(food, { eqMapa = null, base = null, podeLigar = true } = {}) {
  const res = resolverMicrosComOrigem(food, { eqMapa, base });
  const entradas = MICROS.filter(([k]) => res.valores[k] != null);
  const tagEq = res.eqRef ? rotuloOrigemEq(res.eqRef) : '';
  const semNada = !entradas.length;

  return `<div class="eq-box" style="padding-top:6px">
    ${res.temImpresso || res.temEquivalente || res.temEstimado ? `<div class="micro-leg-orig">
      ${res.temImpresso ? `<span class="micro-imp-tag">${ic('circle-check', 'p')} Impresso</span>` : ''}
      ${res.temEquivalente ? `<span class="micro-eq-tag">${ic('layers', 'p')} ${esc(tagEq)}</span>` : ''}
      ${res.temEstimado ? `<span class="micro-est-tag">${ic('sparkles', 'p')} Estimado por IA</span>` : ''}
    </div>` : ''}
    ${semNada ? '<p class="mudo" style="margin:0">Sem micronutrientes cadastrados para este alimento.</p>' : `
      <ul class="mic-origem-lista num">${entradas.map(([k, nome, un]) => {
        const orig = res.origens[k];
        const cls = orig === 'equivalente' ? 'eq' : orig === 'estimado' ? 'est' : 'imp';
        const rot = orig === 'equivalente' ? tagEq : orig === 'estimado' ? 'Estimado por IA' : (food?.fonte === 'TACO' || food?.fonte === 'TBCA' ? `Tabela ${food.fonte}` : 'Impresso no rótulo');
        return `<li><span class="mic-origem-nome"><span>${esc(nome)}</span><small class="mic-origem-tag ${cls}">${esc(rot)}</small></span>
          <span class="mic-origem-val ${cls}">${fmtMic(res.valores[k], un)}</span></li>`;
      }).join('')}</ul>`}
    ${res.eqRef?.resumoEscala?.length ? `<p class="eq-nota-escala">Escala aplicada: ${esc(res.eqRef.resumoEscala.join(', '))}.</p>` : ''}
    ${podeLigar ? `<button type="button" class="btn peq suave" data-ligar-eq style="align-self:flex-start">${ic('layers', 'p')} ${res.eqRef ? 'Trocar equivalente TBCA/TACO' : 'Ligar equivalente TBCA/TACO'}</button>` : ''}
  </div>`;
}

/**
 * Monta e liga um seletor interativo de equivalente TBCA/TACO dentro de `container`.
 * - Propõe os 3 melhores candidatos da base local (nome/categoria/ingredientes + sinônimos).
 * - Pré-seleciona o melhor se `preselecionar` for true (ou mantém `eqInicial`).
 * - Só chama IA se o usuário tocar em "Escolher equivalente com IA".
 * - Permite busca manual na base local e opção "Nenhum".
 * Retorna controlador `{ getRegistro(), atualizarProduto(prod), getCandidatos() }`.
 */
export function montarSeletorEquivalente(container, {
  produto,
  base,
  eqInicial = null,
  preselecionar = true,
  aoMudar = () => {},
} = {}) {
  let prodAtual = { ...produto };
  let candidatos = sugerirEquivalentes(prodAtual, base, { limite: 3 });
  let selecionado = null; // food selecionado
  let escolhidoPor = 'auto';
  let motivoIA = '';
  let buscaManualAberta = false;
  let resultadosBusca = [];
  let termoBusca = '';
  let carregandoIA = false;
  let erroIA = '';

  if (eqInicial?.ignorado) {
    selecionado = null;
    escolhidoPor = 'manual';
  } else if (eqInicial?.id) {
    const f = base?.porId?.get(eqInicial.id);
    if (f) {
      selecionado = f;
      escolhidoPor = eqInicial.escolhidoPor || 'manual';
    }
  } else if (preselecionar && candidatos.length && candidatos[0].score >= SCORE_MIN_AUTO) {
    selecionado = candidatos[0].food;
    escolhidoPor = 'auto';
  }

  const getRegistro = () => (selecionado ? montarRegistroEquivalente(selecionado, prodAtual, { escolhidoPor }) : null);
  const notificar = () => aoMudar(getRegistro(), selecionado);

  const render = () => {
    const listaExibir = [...candidatos];
    if (selecionado && !listaExibir.some((c) => c.food.id === selecionado.id)) {
      listaExibir.unshift({ food: selecionado, motivo: 'escolha manual', manual: true });
    }
    const selId = selecionado?.id || '';

    container.innerHTML = `<div class="eq-box">
      <div class="eq-head">
        <h3 class="eq-head-tit">Equivalente de referência (TBCA/TACO)</h3>
        ${selecionado ? `<span class="micro-eq-tag">${ic('layers', 'p')} ${esc(selecionado.fonte === 'TACO' ? 'TACO' : 'TBCA')}</span>` : ''}
      </div>
      <p class="mudo" style="margin:0;font-size:var(--fs-13)">Usa micronutrientes reais da base local para campos ausentes no rótulo.</p>
      ${listaExibir.length ? `<ul class="eq-cands" role="radiogroup" aria-label="Candidatos equivalentes">
        ${listaExibir.map((c, idx) => {
          const f = c.food;
          const ativo = f.id === selId;
          const melhor = !c.manual && idx === 0 && candidatos[0]?.food.id === f.id;
          return `<li><button type="button" class="eq-cand${ativo ? ' sel' : ''}" role="radio" aria-checked="${ativo}" data-eq-id="${esc(f.id)}" data-eq-por="${c.manual ? 'manual' : 'auto'}">
            <span class="eq-radio" aria-hidden="true">${ativo ? ic('check', 'p') : ''}</span>
            <span class="eq-cand-txt">
              <span class="eq-cand-nome">${esc(f.nome)}</span>
              <span class="eq-cand-sub num">${esc(f.fonte)} · ${fmtKcal(f.kcal)} kcal · P ${fmtG(f.prot)} C ${fmtG(f.carb)} G ${fmtG(f.gord)}${c.motivo ? ` · ${esc(c.motivo)}` : ''}</span>
            </span>
            ${melhor ? '<span class="eq-cand-badge">Sugerido</span>' : ''}
          </button></li>`;
        }).join('')}
        <li><button type="button" class="eq-cand${!selId ? ' sel' : ''}" role="radio" aria-checked="${!selId}" data-eq-nenhum>
          <span class="eq-radio" aria-hidden="true">${!selId ? ic('check', 'p') : ''}</span>
          <span class="eq-cand-txt"><span class="eq-cand-nome">Sem equivalente</span><span class="eq-cand-sub">Usar só rótulo ou estimativa por IA</span></span>
        </button></li>
      </ul>` : '<p class="mudo" style="margin:0">Nenhum candidato automático encontrado. Use a busca manual.</p>'}

      <div class="eq-acoes">
        ${candidatos.length >= 2 ? `<button type="button" class="btn peq suave" data-eq-ia ${carregandoIA ? 'disabled' : ''}>${ic('wand-sparkles', 'p')} ${carregandoIA ? 'Escolhendo…' : 'Escolher equivalente com IA'}</button>` : ''}
        <button type="button" class="btn peq" data-eq-toggle-busca>${ic('search', 'p')} ${buscaManualAberta ? 'Fechar busca' : 'Escolher na mão'}</button>
      </div>
      ${motivoIA ? `<p class="eq-motivo-ia">${ic('sparkles', 'p')} IA: ${esc(motivoIA)}</p>` : ''}
      ${erroIA ? `<p class="erro" style="margin:0">${esc(erroIA)}</p>` : ''}

      ${buscaManualAberta ? `<div class="eq-busca-wrap">
        <input type="search" data-eq-busca value="${esc(termoBusca)}" placeholder="Buscar na TACO/TBCA…" aria-label="Buscar equivalente na TACO ou TBCA">
        ${resultadosBusca.length ? `<ul class="eq-cands">${resultadosBusca.map((f) => `<li>
          <button type="button" class="eq-cand${f.id === selId ? ' sel' : ''}" data-eq-id="${esc(f.id)}" data-eq-por="manual">
            <span class="eq-cand-txt">
              <span class="eq-cand-nome">${esc(f.nome)}</span>
              <span class="eq-cand-sub num">${esc(f.fonte)} · ${fmtKcal(f.kcal)} kcal · P ${fmtG(f.prot)} C ${fmtG(f.carb)} G ${fmtG(f.gord)}</span>
            </span>
          </button></li>`).join('')}</ul>` : termoBusca.trim().length >= 2 ? '<p class="mudo" style="margin:0">Nada encontrado com micronutrientes.</p>' : ''}
      </div>` : ''}

      ${selecionado ? previaEquivalenteHtml(selecionado, prodAtual) : ''}
    </div>`;
  };

  container.addEventListener('click', async (e) => {
    const bId = e.target.closest('[data-eq-id]');
    if (bId) {
      const f = base?.porId?.get(bId.dataset.eqId);
      if (f) {
        selecionado = f;
        escolhidoPor = bId.dataset.eqPor || 'manual';
        motivoIA = '';
        erroIA = '';
        if (buscaManualAberta && bId.closest('.eq-busca-wrap')) buscaManualAberta = false;
        vibrar(6);
        render();
        notificar();
      }
      return;
    }
    if (e.target.closest('[data-eq-nenhum]')) {
      selecionado = null;
      escolhidoPor = 'manual';
      motivoIA = '';
      erroIA = '';
      render();
      notificar();
      return;
    }
    if (e.target.closest('[data-eq-toggle-busca]')) {
      buscaManualAberta = !buscaManualAberta;
      render();
      if (buscaManualAberta) container.querySelector('[data-eq-busca]')?.focus();
      return;
    }
    if (e.target.closest('[data-eq-ia]')) {
      erroIA = '';
      if (!(await motorIA())) {
        erroIA = 'Configure a IA em Configurações › IA para usar esta opção.';
        render();
        return;
      }
      carregandoIA = true;
      render();
      try {
        const escIA = await escolherEquivalenteIA(prodAtual, candidatos);
        const f = base?.porId?.get(escIA.id);
        if (f) {
          selecionado = f;
          escolhidoPor = 'ia';
          motivoIA = escIA.motivo || 'Escolhido entre os 3 candidatos.';
          vibrar(10);
          notificar();
        }
      } catch (err) {
        erroIA = err?.message || 'Não consegui consultar a IA agora.';
      } finally {
        carregandoIA = false;
        render();
      }
    }
  });

  container.addEventListener('input', (e) => {
    const inp = e.target.closest('[data-eq-busca]');
    if (!inp) return;
    termoBusca = inp.value;
    if (termoBusca.trim().length < 2) {
      resultadosBusca = [];
    } else {
      resultadosBusca = buscar(base.indice, termoBusca, { limite: 12, sinonimos: base.porcoes?.sinonimos })
        .filter((f) => (f.fonte === 'TACO' || f.fonte === 'TBCA') && f.mic && Object.values(f.mic).some((v) => v != null))
        .slice(0, 6);
    }
    const ulAntigo = container.querySelector('.eq-busca-wrap .eq-cands, .eq-busca-wrap > p');
    const htmlLista = resultadosBusca.length
      ? `<ul class="eq-cands">${resultadosBusca.map((f) => `<li>
          <button type="button" class="eq-cand${f.id === (selecionado?.id || '') ? ' sel' : ''}" data-eq-id="${esc(f.id)}" data-eq-por="manual">
            <span class="eq-cand-txt">
              <span class="eq-cand-nome">${esc(f.nome)}</span>
              <span class="eq-cand-sub num">${esc(f.fonte)} · ${fmtKcal(f.kcal)} kcal · P ${fmtG(f.prot)} C ${fmtG(f.carb)} G ${fmtG(f.gord)}</span>
            </span>
          </button></li>`).join('')}</ul>`
      : termoBusca.trim().length >= 2 ? '<p class="mudo" style="margin:0">Nada encontrado com micronutrientes.</p>' : '';
    if (ulAntigo) ulAntigo.outerHTML = htmlLista || '<span></span>';
    else if (htmlLista) container.querySelector('.eq-busca-wrap')?.insertAdjacentHTML('beforeend', htmlLista);
  });

  render();
  return {
    getRegistro,
    foiIgnoradoManual: () => !selecionado && escolhidoPor === 'manual',
    getCandidatos: () => candidatos,
    atualizarProduto(novoProd) {
      const mudouNome = novoProd.nome !== prodAtual.nome;
      prodAtual = { ...prodAtual, ...novoProd };
      if (mudouNome) {
        candidatos = sugerirEquivalentes(prodAtual, base, { limite: 3 });
        if (escolhidoPor === 'auto') {
          selecionado = candidatos[0]?.score >= SCORE_MIN_AUTO ? candidatos[0].food : null;
        }
      }
      render();
    },
  };
}

/** Folha para ligar ou trocar o equivalente TBCA/TACO de um alimento ou item (inclusive adição rápida). */
export async function folhaLigarEquivalente(obj, { aoSalvar } = {}) {
  const [base, eqMapa] = await Promise.all([carregarBase(), lerEquivalentesKv(db)]);
  const chave = chaveEquivalenteItem(obj);
  const atual = obj.equivalenteRef || (chave && eqMapa[chave]) || null;
  const prod = obj.por100 ? { ...obj.por100, nome: obj.nome, marca: obj.marca, ingredientes: obj.ingredientes } : obj;

  const p = abrirFolha('Equivalente TBCA/TACO', `<p class="mudo" style="margin:0 0 8px">${esc(obj.nome || 'Alimento')}</p>
    <div id="eq-slot"></div>
    <div class="eq-acoes" style="margin-top:12px">
      <button type="button" class="btn prim bloco" data-eq-salvar>Salvar equivalente</button>
    </div>`, { foco: false });

  const ctrl = montarSeletorEquivalente(p.querySelector('#eq-slot'), {
    produto: prod,
    base,
    eqInicial: atual,
    preselecionar: !atual,
  });

  p.querySelector('[data-eq-salvar]').onclick = async () => {
    const reg = ctrl.getRegistro();
    if (chave) {
      await salvarEquivalenteKv(db, chave, reg || { ignorado: true, atualizadoEm: Date.now() });
    }
    if (String(obj.id || '').startsWith('c-')) {
      const c = await catalogo();
      const real = c.porId.get(obj.id);
      if (real) await salvarAlimento(aplicarEquivalenteNoAlimento(real, reg));
    }
    fecharFolha();
    vibrar(10);
    aviso(reg ? `Vinculado: ${rotuloOrigemEq(reg)}` : 'Equivalente removido');
    await aoSalvar?.(reg);
  };
}

// ---------- Auto-vinculação TBCA/TACO em segundo plano ----------

const autoEqVerificados = new Set();

/**
 * Garante automaticamente o melhor equivalente TBCA/TACO para um único alimento sem micros impressos.
 * Respeita remoção manual (`ignorado: true`) e nunca sobrescreve tabela impressa nem escolha anterior.
 */
export async function garantirEquivalenteAuto(food, base = null) {
  if (!food) return null;
  const chave = chaveEquivalenteItem(food);
  if (!chave) return null;
  const [b, eqMapa] = await Promise.all([
    base?.foods?.length ? Promise.resolve(base) : carregarBase().catch(() => null),
    lerEquivalentesKv(db).catch(() => ({})),
  ]);
  if (!b?.foods?.length) return null;
  if (b.porId?.get(chave)?.mic && Object.values(b.porId.get(chave).mic).some((v) => v != null)) return null;
  if (!precisaEquivalente(food, eqMapa)) return obterRegistroEquivalente(food, eqMapa, b);
  if (autoEqVerificados.has(chave)) return null;
  autoEqVerificados.add(chave);
  const prod = food.por100 ? { ...food.por100, nome: food.nome, marca: food.marca, ingredientes: food.ingredientes } : food;
  const reg = escolherEquivalenteAuto(prod, b);
  if (!reg) return null;
  await salvarEquivalenteKv(db, chave, reg).catch(() => {});
  return reg;
}

/**
 * Vincula automaticamente equivalentes TBCA/TACO para alimentos de Meus alimentos e itens recentes do diário
 * que ainda não têm tabela de micronutrientes nem escolha manual/opt-out. Grava tudo em lote único no kv.
 */
export async function autoLigarEquivalentesFaltantes(base = null, { itens = [], customFoods = null } = {}) {
  const eqMapa = await lerEquivalentesKv(db).catch(() => ({}));
  // Se o sync em tempo real está ativo e online, aguarda o pull inicial para não vencer por LWW sobre escolhas do outro aparelho.
  if (typeof navigator !== 'undefined' && navigator.onLine !== false && !syncInicialPronto()) {
    return { adicionados: 0, eqMapa, adiadoSync: true };
  }
  const b = base?.foods?.length ? base : await carregarBase().catch(() => null);
  if (!b?.foods?.length) return { adicionados: 0, eqMapa };

  const listaCustom = Array.isArray(customFoods)
    ? customFoods
    : (await db.getAll('customFoods').catch(() => [])).map(([, v]) => v).filter(Boolean);

  const candidatos = [];
  const vistos = new Set();

  const enfileirar = (obj) => {
    if (!obj) return;
    const chave = chaveEquivalenteItem(obj);
    if (!chave || vistos.has(chave) || autoEqVerificados.has(chave)) return;
    vistos.add(chave);
    const nativo = b.porId?.get(chave);
    if (nativo && temMicros(nativo)) return;
    if (eqMapa[chave]?.id || eqMapa[chave]?.ignorado) return;
    if (obj.equivalenteRef?.id || obj.por100?.equivalenteRef?.id) return;
    if (temMicros(obj) || temMicros(obj.por100)) return;
    candidatos.push({ chave, obj });
  };

  for (const f of listaCustom) enfileirar(f);
  for (const it of itens || []) {
    if (!it || it.planejado) continue;
    // Itens rápidos genéricos (ex.: "Almoço") não devem receber equivalente automático vago
    if (it.rapido && String(it.nome || '').trim().split(/\s+/).length < 2) continue;
    enfileirar(it);
  }

  if (!candidatos.length) return { adicionados: 0, eqMapa };

  const novos = {};
  let adicionados = 0;
  for (const { chave, obj } of candidatos) {
    autoEqVerificados.add(chave);
    const prod = obj.por100 ? { ...obj.por100, nome: obj.nome, marca: obj.marca, ingredientes: obj.ingredientes } : obj;
    const reg = escolherEquivalenteAuto(prod, b);
    if (reg) {
      novos[chave] = reg;
      adicionados += 1;
    }
  }

  if (!adicionados) return { adicionados: 0, eqMapa };
  const atualizado = await salvarEquivalentesEmLoteKv(db, novos).catch(() => eqMapa);
  return { adicionados, eqMapa: atualizado };
}

/**
 * Folha "Completar micronutrientes" em Meus alimentos:
 * lista alimentos cadastrados sem micros impressos nem equivalente, sugere os 3 melhores candidatos
 * (1º pré-selecionado) e permite aplicar em lote ou ajustar um por um (manual ou IA).
 */
export async function folhaCompletarMicros({ aoSalvar } = {}) {
  const [cat, eqMapa] = await Promise.all([catalogo(), lerEquivalentesKv(db)]);
  const base = cat.base;
  const pendentes = cat.meus.filter((f) => precisaEquivalente(f, eqMapa));
  const jaCompletos = cat.meus.length - pendentes.length;

  if (!pendentes.length) {
    return abrirFolha('Completar micronutrientes', `
      <p class="nota">${ic('circle-check', 'p')} Todos os ${cat.meus.length} alimentos de Meus alimentos já têm micronutrientes ou equivalente TBCA/TACO.</p>
      <button type="button" class="btn prim bloco" data-fechar-cm>Fechar</button>`, { foco: false })
      .querySelector('[data-fechar-cm]').onclick = fecharFolha;
  }

  // Mapa foodId -> { food, reg, candidatos, escolhidoPor, pulado }
  const escolhas = new Map();
  for (const f of pendentes) {
    const cands = sugerirEquivalentes(f, base, { limite: 3 });
    escolhas.set(f.id, {
      food: f,
      candidatos: cands,
      selId: cands[0]?.food.id || '',
      escolhidoPor: 'auto',
      pulado: !cands.length,
    });
  }

  const p = abrirFolha('Completar micronutrientes', `<div class="eq-box">
    <p class="mudo" style="margin:0">${pendentes.length} ${pendentes.length === 1 ? 'alimento sem equivalente' : 'alimentos sem equivalente'} (${jaCompletos} já completos). Escolha o equivalente TBCA/TACO ou pule.</p>
    <div class="comp-mic-lista" id="cm-lista"></div>
    <button type="button" class="btn prim bloco" data-cm-aplicar>Aplicar selecionados</button>
  </div>`, { foco: false });

  const listaEl = p.querySelector('#cm-lista');
  const btnAplicar = p.querySelector('[data-cm-aplicar]');

  const atualizarBotao = () => {
    const n = [...escolhas.values()].filter((x) => !x.pulado && x.selId).length;
    btnAplicar.textContent = n ? `Aplicar em ${n} ${n === 1 ? 'alimento' : 'alimentos'}` : 'Nenhum selecionado';
    btnAplicar.disabled = !n;
  };

  const renderLista = () => {
    listaEl.innerHTML = pendentes.map((f) => {
      const st = escolhas.get(f.id);
      return `<div class="comp-mic-item" data-cm-food="${esc(f.id)}">
        <div class="comp-mic-topo">
          <div><b>${esc(f.nome)}</b><small class="num">${fmtKcal(f.kcal)} kcal · P ${fmtG(f.prot)} C ${fmtG(f.carb)} G ${fmtG(f.gord)}</small></div>
          <button type="button" class="btn texto peq comp-mic-pular" data-cm-pular="${esc(f.id)}">${st.pulado ? 'Incluir' : 'Pular'}</button>
        </div>
        ${st.pulado ? '<p class="mudo" style="margin:0;font-size:var(--fs-12)">Será pulado.</p>' : `
          <ul class="eq-cands">
            ${st.candidatos.map((c, idx) => {
              const ativo = c.food.id === st.selId;
              return `<li><button type="button" class="eq-cand${ativo ? ' sel' : ''}" data-cm-sel="${esc(f.id)}" data-eq-id="${esc(c.food.id)}">
                <span class="eq-radio" aria-hidden="true">${ativo ? ic('check', 'p') : ''}</span>
                <span class="eq-cand-txt">
                  <span class="eq-cand-nome">${esc(c.food.nome)}</span>
                  <span class="eq-cand-sub num">${esc(c.food.fonte)} · ${fmtKcal(c.food.kcal)} kcal${c.motivo ? ` · ${esc(c.motivo)}` : ''}</span>
                </span>
                ${idx === 0 ? '<span class="eq-cand-badge">Sugerido</span>' : ''}
              </button></li>`;
            }).join('') || '<li style="padding:10px 12px" class="mudo">Sem sugestão automática.</li>'}
          </ul>
          <div class="eq-acoes">
            ${st.candidatos.length >= 2 ? `<button type="button" class="btn peq suave" data-cm-ia="${esc(f.id)}">${ic('wand-sparkles', 'p')} Escolher equivalente com IA</button>` : ''}
            <button type="button" class="btn peq" data-cm-manual="${esc(f.id)}">${ic('search', 'p')} Escolher na mão</button>
          </div>`}
      </div>`;
    }).join('');
    atualizarBotao();
  };

  p.addEventListener('click', async (e) => {
    const bPular = e.target.closest('[data-cm-pular]');
    if (bPular) {
      const st = escolhas.get(bPular.dataset.cmPular);
      if (st) { st.pulado = !st.pulado; renderLista(); }
      return;
    }
    const bSel = e.target.closest('[data-cm-sel]');
    if (bSel) {
      const st = escolhas.get(bSel.dataset.cmSel);
      if (st) { st.selId = bSel.dataset.eqId; st.escolhidoPor = 'manual'; renderLista(); }
      return;
    }
    const bManual = e.target.closest('[data-cm-manual]');
    if (bManual) {
      const f = pendentes.find((x) => x.id === bManual.dataset.cmManual);
      if (f) {
        folhaLigarEquivalente(f, {
          aoSalvar: async () => { await aoSalvar?.(); folhaCompletarMicros({ aoSalvar }); },
        });
      }
      return;
    }
    const bIA = e.target.closest('[data-cm-ia]');
    if (bIA) {
      const st = escolhas.get(bIA.dataset.cmIa);
      if (!st) return;
      if (!(await motorIA())) return aviso('Configure a IA em Configurações › IA.');
      bIA.disabled = true;
      bIA.textContent = 'Escolhendo…';
      try {
        const res = await escolherEquivalenteIA(st.food, st.candidatos);
        st.selId = res.id;
        st.escolhidoPor = 'ia';
        renderLista();
        aviso(res.motivo ? `IA: ${res.motivo}` : 'Equivalente escolhido pela IA');
      } catch (err) {
        bIA.disabled = false;
        bIA.innerHTML = `${ic('wand-sparkles', 'p')} Escolher equivalente com IA`;
        aviso(err?.message || 'Não consegui consultar a IA agora.');
      }
      return;
    }
    if (e.target.closest('[data-cm-aplicar]')) {
      const paresKv = {};
      let n = 0;
      for (const st of escolhas.values()) {
        if (st.pulado || !st.selId) continue;
        const eqFood = base.porId.get(st.selId);
        if (!eqFood) continue;
        const reg = montarRegistroEquivalente(eqFood, st.food, { escolhidoPor: st.escolhidoPor });
        if (!reg) continue;
        paresKv[st.food.id] = reg;
        await salvarAlimento(aplicarEquivalenteNoAlimento(st.food, reg));
        n++;
      }
      if (n) await salvarEquivalentesEmLoteKv(db, paresKv);
      fecharFolha();
      vibrar(12);
      aviso(`${n} ${n === 1 ? 'alimento atualizado' : 'alimentos atualizados'} com equivalente TBCA/TACO`);
      await aoSalvar?.();
    }
  });

  renderLista();
}
