// views/quantidade.js — folha para escolher quantidade (gramas, mL ou porção caseira) e refeição.
// Usada ao adicionar um alimento e ao editar um item do diário. Teclado numérico próprio (o do Android não abre),
// atalhos de ½ · 1 · 1½ · 2 porções e prévia do que sobra no dia depois do lançamento.

import { estado, salvarConfig, lerDia, gravarDia, pesoAtual } from '../state.js';
import { ic } from '../icones.js';
import { carregarBase, porcoesDe, rotuloFonte, ehLiquido, densidadeDe, unidadePadraoAlimento } from '../foods.js';
import { nutrientesPorGramas, totalDia, ehTreino, criarItem, adicionarItem, verificarSodioAlto, mensagemAlertaSodio } from '../diary.js';
import { metaDoDia } from '../goals.js';
import { abrirFolha, fecharFolha, esc, aviso, vibrar, registrarReabridor } from '../ui.js';
import { salvarRascunho, lerRascunho, apagarRascunho } from '../rascunhos.js';
import { ehFavorito, alternarFavorito, catalogo, registrarRecente } from '../custom.js';
import { folhaAlimento } from './alimento-form.js';
import { seloNovaHtml, badgeAlertasHtml, blocoRotuloHtml } from './foto-ia.js';
import { blocoOrigemMicrosHtml, folhaLigarEquivalente, garantirEquivalenteAuto } from './micros-ui.js';
import { lerEquivalentesKv, precisaEquivalente } from '../micros.js';
import { db } from '../db.js';
import { avaliarSuspeito } from '../inteligencia.js';
import { contextoSuspeito } from './sugestao.js';
import { chaveData, fmtKcal, fmtMacro, fmtNum, fmtG, lerNumero } from '../utils.js';

export const ID_FOLHA_QUANTIDADE = 'folha-quantidade';
const CHAVE_RASC_QTD = 'quantidade';
const ATALHOS = [[0.5, '½'], [1, '1'], [1.5, '1½'], [2, '2']];

/** Restante do dia (kcal e proteína) antes deste lançamento; `descontar` = nutrientes do item em edição. */
async function restanteAntes(data, descontar) {
  const dia = await lerDia(data);
  const meta = metaDoDia(estado.metas, data, await pesoAtual(), { treino: ehTreino(dia) });
  const t = totalDia(dia);
  return { kcal: meta.kcal - t.kcal + (descontar?.kcal || 0), prot: meta.prot - t.prot + (descontar?.prot || 0) };
}

/**
 * food: objeto com valores por 100 g (alimento da base ou snapshot por100 do item).
 * opcoes: { titulo, g, porcao, refId, botao, data, planejado, descontar, aoConfirmar({g, porcao, refId, planejado}), aoApagar }
 */
export async function folhaQuantidade(food, opcoes) {
  const [baseObj, eqMapaIni] = await Promise.all([
    carregarBase().catch(() => ({ porcoes: {} })),
    lerEquivalentesKv(db).catch(() => ({})),
  ]);
  let eqMapa = eqMapaIni;
  if (precisaEquivalente(food, eqMapa) && baseObj?.foods?.length) {
    const regAuto = await garantirEquivalenteAuto(food, baseObj).catch(() => null);
    if (regAuto) eqMapa = await lerEquivalentesKv(db).catch(() => eqMapa);
  }
  const tabela = baseObj?.porcoes || {};
  const porcoes = porcoesDe(food, tabela, estado.config.porcoesUsuario);
  // "1 grama" sempre disponível como porção: quantidade conta gramas, de 1 em 1
  const lista = [...porcoes, { nome: 'grama', g: 1, umG: true }];
  const ultima = estado.config.ultimaQtd[food.id];
  const dens = densidadeDe(food, tabela);   // g/mL (1 se não houver valor com fonte)
  const editando = opcoes.g != null || !!opcoes.porcao;
  const padrao = unidadePadraoAlimento(food, { ultima, tabela });
  // Ao adicionar: sempre gramas (sólidos) ou mL (líquidos), nunca 'porção' (mantém porção só ao editar item salvo assim).
  const ref = editando ? opcoes.porcao : null;
  let modo = editando
    ? (ref?.ml ? 'ml' : opcoes.porcao ? 'porcao' : (ehLiquido(food, tabela) ? 'ml' : 'g'))
    : padrao.modo;
  const porcaoIni = ref?.ml ? null : (editando ? opcoes.porcao : null);
  const gIni = editando
    ? (ref?.ml ? ref.qtd : opcoes.g ?? (modo === 'ml' ? 200 : 100))
    : padrao.qtd;
  const refs = estado.config.refeicoes;
  const refIni = opcoes.refId || refs[0]?.id;
  const falta = ['kcal', 'prot', 'carb', 'gord'].filter((k) => food[k] == null);
  const data = opcoes.data || estado.dataAtual;
  const futuro = data > chaveData();
  const iSel = Math.max(0, porcaoIni ? lista.findIndex((p) => p.nome === porcaoIni.nome) : 0);
  const antes = await restanteAntes(data, opcoes.descontar).catch(() => null);
  const detRotulo = blocoRotuloHtml(food, { mostrarMicrosEst: false });
  const detMicrosOrigem = blocoOrigemMicrosHtml(food, { eqMapa, base: baseObj, podeLigar: true });
  const selosRot = `${seloNovaHtml(food.nova, { compacto: true, food })}${badgeAlertasHtml(food.alertas)}`;

  let limparRascAoFechar = true;
  let gravarRascQtd = () => {};
  let onKeyQtd = null;
  const onHideQtd = () => gravarRascQtd();
  const desligarQtd = () => {
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', onHideQtd);
    if (typeof document !== 'undefined' && onKeyQtd) document.removeEventListener('keydown', onKeyQtd);
  };
  if (typeof window !== 'undefined') window.addEventListener('pagehide', onHideQtd);

  const painel = abrirFolha(opcoes.titulo || food.nome, `
    <div class="qtd-topo">
      <p class="mudo" style="margin:0;flex:1;min-width:0;font-size:var(--fs-12);line-height:1.25">${opcoes.titulo ? esc(food.nome) + ' · ' : ''}${esc(rotuloFonte(food))}${food.marca ? ` · ${esc(food.marca)}` : ''} · ${fmtKcal(food.kcal)} kcal/100g</p>
      ${opcoes.semAcoes ? '' : `<div class="qtd-topo-acoes">
        <button type="button" class="btn peq" data-fav aria-pressed="${ehFavorito(food.id)}" aria-label="Favoritar">${ehFavorito(food.id) ? ic('star', 'cheio') : ic('star')}</button>
        ${String(food.id).startsWith('c-') ? '<button type="button" class="btn peq" data-editar-alim aria-label="Editar alimento">' + ic('notebook-pen', 'p') + '</button>'
          : String(food.id).startsWith('r-') ? '<button type="button" class="btn peq" data-editar-rec aria-label="Editar receita">' + ic('notebook-pen', 'p') + '</button>'
          : '<button type="button" class="btn peq" data-duplicar aria-label="Duplicar e editar">' + ic('copy', 'p') + '</button>'}</div>`}
    </div>
    ${selosRot || detRotulo ? `<div class="qtd-rot-wrap">
      ${selosRot ? `<div class="qtd-selos">${selosRot}</div>` : ''}
      ${detRotulo ? `<details class="rot-detalhe"><summary>Qualidade, ingredientes e alertas</summary>${detRotulo}</details>` : ''}
    </div>` : ''}
    <details class="rot-detalhe" style="margin:4px 0"><summary>Micronutrientes e origem</summary>${detMicrosOrigem}</details>
    ${falta.includes('kcal') ? `<div class="nota alerta" style="margin:4px 0"><p style="margin:0 0 6px"><b>Sem dados na ${esc(food.fonte || 'fonte')}</b>: use o rótulo ou busque no Open Food Facts.</p>
      <button type="button" class="btn peq" data-criar-rotulo>Criar pelo rótulo</button></div>`
      : falta.length ? '<p class="nota alerta" style="margin:4px 0;padding:6px 10px;font-size:var(--fs-12)">Alguns nutrientes não constam na fonte (contam como 0).</p>' : ''}
    <div class="qtd-controle-grid">
      <div class="qtd-col-un" role="group" aria-label="Unidade">
        <button type="button" data-modo="g" aria-pressed="${modo === 'g'}">Gramas</button>
        <button type="button" data-modo="ml" aria-pressed="${modo === 'ml'}">mL</button>
        <button type="button" data-modo="porcao" aria-pressed="${modo === 'porcao'}">Porção</button>
      </div>
      <div class="qtd-col-visor">
        <div class="qtd-visor" aria-live="polite">
          <input type="hidden" name="g" value="${fmtNum(Math.round(gIni * 10) / 10)}">
          <input type="hidden" name="qtd" value="${fmtNum(porcaoIni?.qtd ?? 1)}">
          <span class="qtd-num num" id="qtd-display" aria-label="Quantidade">${fmtNum(modo === 'porcao' ? (porcaoIni?.qtd ?? 1) : Math.round(gIni * 10) / 10)}</span>
          <span class="qtd-un" id="un"></span>
        </div>
        <span class="mudo qtd-at-rot" id="at-rot"></span>
      </div>
      <div class="qtd-col-at" role="group" aria-label="Atalhos de porção">${ATALHOS.map(([k, r]) =>
        `<button type="button" class="chip-tog" data-atalho="${k}">${r}</button>`).join('')}</div>
    </div>
    <div id="m-p" class="qtd-porcao-row"><select name="porcao" aria-label="Porção">${lista.map((p, i) =>
      `<option value="${i}" ${i === iSel ? 'selected' : ''}>${p.umG ? '1 grama (1 em 1 g)' : `${esc(p.nome)} (${fmtNum(p.g)} g)`}</option>`).join('')}</select>
      <button type="button" class="btn texto peq" data-editar-porcoes>Editar</button></div>
    <div class="teclado" role="group" aria-label="Teclado numérico">${['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', 'apagar'].map((k) =>
      k === 'apagar' ? `<button type="button" data-tecla="apagar" aria-label="Apagar">${ic('delete', 'p')}</button>`
        : `<button type="button" data-tecla="${k}">${k}</button>`).join('')}</div>
    <p class="mudo" id="nota-ml" style="margin:2px 0;font-size:var(--fs-12)">${dens === 1 ? 'mL convertido como 1 mL ≈ 1 g.' : `1 mL ≈ ${fmtNum(dens)} g (FAO/INFOODS).`}</p>
    <div class="qtd-macros-card num" id="calc"></div>
    ${antes ? '<p class="previa num" id="previa"></p>' : ''}
    <p class="erro" id="erro" style="min-height:0;margin:2px 0"></p>
    <p class="nota alerta alerta-suspeito" id="suspeito" hidden></p>
    <div class="qtd-ref-row">
      <select name="ref" aria-label="Refeição">${refs.map((r) =>
        `<option value="${r.id}" ${r.id === refIni ? 'selected' : ''}>${esc(r.nome)}</option>`).join('')}</select>
      ${opcoes.aoApagar ? '<button type="button" class="btn perigo peq" data-apagar aria-label="Apagar">' + ic('trash-2', 'p') + '</button>' : ''}
      <button type="button" class="btn prim qtd-ok" data-ok>${esc(opcoes.botao || 'Adicionar')}</button>
    </div>
    <label class="linha-chave qtd-plan"><span>Planejado<small>Ainda não comi: não soma até confirmar</small></span>
      <span class="chave"><input type="checkbox" name="planejado" ${opcoes.planejado ?? futuro ? 'checked' : ''}><i></i></span></label>`, {
    id: ID_FOLHA_QUANTIDADE,
    foco: false,
    fechar: () => {
      desligarQtd();
      if (limparRascAoFechar) apagarRascunho(CHAVE_RASC_QTD);
    },
  });

  if (typeof document !== 'undefined' && document.activeElement && !painel.contains(document.activeElement)) {
    try { document.activeElement.blur(); } catch {}
  }

  const $p = (s) => painel.querySelector(s);
  const campoAtivo = () => $p(modo === 'porcao' ? '[name=qtd]' : '[name=g]');
  let substituir = true;   // a 1ª tecla troca o número inteiro (como selecionar tudo)
  const porcaoSel = () => lista[Number($p('[name=porcao]').value)];
  // porção de referência dos atalhos: a escolhida (modo porção) ou a 1ª conhecida do alimento
  const porcaoAtalho = () => (modo === 'porcao' ? porcaoSel() : porcoes[0] || { nome: '100 g', g: 100 });
  const ler = () => {
    if (modo === 'g') return { g: lerNumero($p('[name=g]').value), porcao: null };
    if (modo === 'ml') {
      const ml = lerNumero($p('[name=g]').value);
      return { g: ml * dens, porcao: { nome: 'mL', g: dens, qtd: ml, ml: true } };
    }
    const p = porcaoSel(), qtd = lerNumero($p('[name=qtd]').value);
    return { g: p.g * qtd, porcao: { nome: p.nome, g: p.g, qtd } };
  };
  gravarRascQtd = () => {
    if (!painel.isConnected) return;
    const q = ler();
    salvarRascunho(CHAVE_RASC_QTD, {
      food,
      g: Number.isFinite(q.g) && q.g > 0 ? q.g : undefined,
      porcao: q.porcao || null,
      refId: $p('[name=ref]')?.value || refIni,
      data,
      titulo: opcoes.titulo || '',
      botao: opcoes.botao || 'Adicionar',
      planejado: !!$p('[name=planejado]')?.checked,
    });
  };
  gravarRascQtd();
  const erroDe = ({ g }) => (isNaN(g) || g <= 0 ? 'Informe uma quantidade maior que zero.' : g > 5000 ? 'Quantidade acima de 5000 g.' : '');
  let confirmado = false;   // lançamento suspeito: 2º toque em "Lançar mesmo assim" confirma
  const atualizar = () => {
    if (confirmado) { confirmado = false; $p('#suspeito').hidden = true; $p('[data-ok]').textContent = opcoes.botao || 'Adicionar'; }
    $p('#m-p').hidden = modo !== 'porcao';
    $p('#qtd-display').textContent = campoAtivo().value;
    $p('#nota-ml').hidden = modo !== 'ml';
    $p('#un').textContent = modo === 'ml' ? 'mL' : modo === 'g' ? 'g' : porcaoSel().umG ? 'g' : `× ${porcaoSel().nome}`;
    const pa = porcaoAtalho();
    $p('#at-rot').textContent = modo === 'porcao' ? 'porções' : `× ${pa.nome} (${fmtNum(pa.g)} g)`;
    const q = ler(), erro = erroDe(q);
    $p('#erro').textContent = erro;
    if (erro) { $p('#calc').innerHTML = ''; if ($p('#previa')) $p('#previa').textContent = ''; return; }
    const { n } = nutrientesPorGramas(food, q.g);
    const kCarb = Math.max(0, (n.carb || 0) * 4);
    const kGord = Math.max(0, (n.gord || 0) * 9);
    const kProt = Math.max(0, (n.prot || 0) * 4);
    const kSoma = kCarb + kGord + kProt;
    let pctC = 0, pctG = 0, pctP = 0;
    if (kSoma > 0) {
      const brutos = [(kCarb / kSoma) * 100, (kGord / kSoma) * 100, (kProt / kSoma) * 100];
      const pisos = brutos.map((x) => Math.floor(x));
      let faltaPct = 100 - (pisos[0] + pisos[1] + pisos[2]);
      const ordResto = [0, 1, 2].sort((a, b) => (brutos[b] - pisos[b]) - (brutos[a] - pisos[a]));
      for (let i = 0; i < faltaPct; i += 1) pisos[ordResto[i % 3]] += 1;
      [pctC, pctG, pctP] = pisos;
    }
    const R = 30, C = 2 * Math.PI * R;
    const fC = kSoma > 0 ? kCarb / kSoma : 0;
    const fG = kSoma > 0 ? kGord / kSoma : 0;
    const fP = kSoma > 0 ? kProt / kSoma : 0;
    const lC = fC * C, lG = fG * C, lP = fP * C;
    const nSegs = [lC, lG, lP].filter((v) => v > 0.2).length;
    const gap = (v) => (nSegs > 1 && v > 2.5 ? v - 1.5 : v);
    const offC = 0, offG = -lC, offP = -(lC + lG);
    const qtdSub = modo === 'ml' ? `${fmtNum(Math.round(q.porcao.qtd))} mL` : `${fmtNum(Math.round(q.g))} g`;
    $p('#calc').innerHTML = `
      <div class="qtd-donut-wrap" aria-label="${fmtKcal(n.kcal)} kcal em ${qtdSub}">
        <svg class="qtd-donut" viewBox="0 0 74 74" width="74" height="74" aria-hidden="true">
          <circle class="qtd-donut-trilha" cx="37" cy="37" r="${R}"/>
          ${kSoma > 0 ? `
            ${lC > 0.2 ? `<circle class="qtd-donut-seg carb" cx="37" cy="37" r="${R}" stroke-dasharray="${gap(lC).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${offC.toFixed(2)}"/>` : ''}
            ${lG > 0.2 ? `<circle class="qtd-donut-seg gord" cx="37" cy="37" r="${R}" stroke-dasharray="${gap(lG).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${offG.toFixed(2)}"/>` : ''}
            ${lP > 0.2 ? `<circle class="qtd-donut-seg prot" cx="37" cy="37" r="${R}" stroke-dasharray="${gap(lP).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${offP.toFixed(2)}"/>` : ''}
          ` : ''}
        </svg>
        <div class="qtd-donut-centro"><b>${fmtKcal(n.kcal)}</b><span>kcal</span></div>
      </div>
      <div class="qtd-macros-cols">
        <div class="qtd-m-col"><span class="qtd-m-pct carb">${pctC}%</span><b class="qtd-m-g">${fmtMacro(n.carb)} g</b><small>Carb</small></div>
        <div class="qtd-m-col"><span class="qtd-m-pct gord">${pctG}%</span><b class="qtd-m-g">${fmtMacro(n.gord)} g</b><small>Gorduras</small></div>
        <div class="qtd-m-col"><span class="qtd-m-pct prot">${pctP}%</span><b class="qtd-m-g">${fmtMacro(n.prot)} g</b><small>Proteínas</small></div>
      </div>`;
    const pv = $p('#previa');
    if (pv) {
      const plan = $p('[name=planejado]').checked;
      const k = antes.kcal - (plan ? 0 : n.kcal), pr = antes.prot - (plan ? 0 : n.prot);
      pv.classList.toggle('acima', k < 0);
      pv.innerHTML = plan ? 'Planejado: não muda o restante de hoje até você confirmar.'
        : `Depois disto: ${k >= 0 ? `faltam <b>${fmtKcal(k)} kcal</b>` : `<b>${fmtKcal(-k)} kcal acima</b> da meta`}${pr > 0 ? ` · ${fmtG(pr)} g de proteína` : ' · proteína batida'}`;
    }
    gravarRascQtd();
  };
  /** Teclado numérico: dígitos, vírgula e apagar no campo ativo. */
  const tecla = (k) => {
    const inp = campoAtivo();
    let v = substituir ? '' : inp.value;
    substituir = false;
    if (k === 'apagar') v = v.slice(0, -1);
    else if (k === ',') { if (!v.includes(',')) v = (v || '0') + ','; }
    else if (v.replace(',', '').length < 6) v = v === '0' ? k : v + k;
    inp.value = v || '0';
    vibrar(5);
  };
  const selecionarModo = (novoModo) => {
    modo = novoModo;
    substituir = true;
    painel.querySelectorAll('[data-modo]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.modo === novoModo));
  };
  onKeyQtd = (e) => {
    if (!painel.isConnected) { desligarQtd(); return; }
    if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
    const folhaEl = document.getElementById('folha');
    if (folhaEl?.hidden || document.querySelector('dialog[open]')) return;
    const ativo = document.activeElement;
    if (ativo && painel.contains(ativo)) {
      if (ativo.tagName === 'TEXTAREA' || ativo.isContentEditable) return;
      if (ativo.tagName === 'INPUT' && ativo.type !== 'checkbox' && ativo.type !== 'hidden') return;
      if (ativo.tagName === 'SELECT') return;
    }
    const soltarBotao = () => {
      if (ativo && painel.contains(ativo) && ativo.tagName === 'BUTTON') {
        try { ativo.blur(); } catch {}
      }
    };
    const k = e.key;
    if (k >= '0' && k <= '9') {
      e.preventDefault();
      soltarBotao();
      tecla(k);
      atualizar();
    } else if (k === ',' || k === '.') {
      e.preventDefault();
      soltarBotao();
      tecla(',');
      atualizar();
    } else if (k === 'Backspace') {
      e.preventDefault();
      soltarBotao();
      tecla('apagar');
      atualizar();
    } else if (k === 'Delete') {
      e.preventDefault();
      soltarBotao();
      campoAtivo().value = '0';
      substituir = true;
      atualizar();
    } else if (k === 'Enter') {
      if (ativo && painel.contains(ativo)) {
        if (ativo.tagName === 'SUMMARY' || ativo.tagName === 'A') return;
        if (ativo.tagName === 'BUTTON' && !('ok' in ativo.dataset)) return;
      }
      e.preventDefault();
      $p('[data-ok]')?.click();
    } else if (k === 'g' || k === 'G') {
      e.preventDefault();
      soltarBotao();
      selecionarModo('g');
      atualizar();
    } else if (k === 'm' || k === 'M') {
      e.preventDefault();
      soltarBotao();
      selecionarModo('ml');
      atualizar();
    } else if (k === 'p' || k === 'P') {
      e.preventDefault();
      soltarBotao();
      selecionarModo('porcao');
      atualizar();
    }
  };
  if (typeof document !== 'undefined') document.addEventListener('keydown', onKeyQtd);
  painel.addEventListener('click', async (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.tecla) tecla(t.dataset.tecla);
    else if (t.dataset.atalho) {
      const k = Number(t.dataset.atalho);
      if (modo === 'porcao') $p('[name=qtd]').value = fmtNum(k);
      else {
        const g = porcaoAtalho().g * k;
        $p('[name=g]').value = fmtNum(Math.round((modo === 'ml' ? g / dens : g) * 10) / 10);
      }
      substituir = true;
    } else if (t.dataset.modo) {
      // gramas <-> mL: mantém o número digitado
      modo = t.dataset.modo;
      substituir = true;
      painel.querySelectorAll('[data-modo]').forEach((b) => b.setAttribute('aria-pressed', b === t));
    } else if ('fav' in t.dataset) {
      const fav = alternarFavorito(food.id);
      t.innerHTML = fav ? ic('star', 'cheio') + ' Favorito' : ic('star') + ' Favoritar';
      t.setAttribute('aria-pressed', fav);
      return;
    } else if ('editarAlim' in t.dataset || 'duplicar' in t.dataset) {
      desligarQtd();
      const c = await catalogo();
      const atual = c.porId.get(food.id) || food;
      const reabrir = (novo) => folhaQuantidade(novo, { ...opcoes, g: undefined, porcao: null });
      return 'duplicar' in t.dataset
        ? folhaAlimento(null, { duplicarDe: atual, aoSalvar: reabrir })
        : folhaAlimento(atual, { aoSalvar: reabrir, aoApagar: opcoes.aoMudarCatalogo });
    } else if ('ligarEq' in t.dataset) {
      desligarQtd();
      limparRascAoFechar = false;
      return folhaLigarEquivalente(food, {
        aoSalvar: async (reg) => {
          const atualizado = reg
            ? { ...food, equivalenteRef: { id: reg.id, nome: reg.nome, fonte: reg.fonte, escolhidoPor: reg.escolhidoPor, resumoEscala: reg.resumoEscala }, micEq: reg.micEq }
            : { ...food, equivalenteRef: undefined, micEq: undefined };
          opcoes.aoMudarCatalogo?.();
          folhaQuantidade(atualizado, opcoes);
        },
      });
    } else if ('criarRotulo' in t.dataset) {
      desligarQtd();
      // só o nome vem da base; os valores são digitados do rótulo (nada é inventado)
      return folhaAlimento(null, { prefill: { nome: food.nome, fonte: 'rótulo' },
        aoSalvar: (novo) => folhaQuantidade(novo, { ...opcoes, g: undefined, porcao: null }) });
    } else if ('editarRec' in t.dataset) {
      fecharFolha();
      location.hash = '#receita?id=' + encodeURIComponent(food.id);
      return;
    } else if ('editarPorcoes' in t.dataset) {
      desligarQtd();
      limparRascAoFechar = false;
      return editarPorcoes(food, porcoes, () => folhaQuantidade(food, opcoes));
    } else if ('apagar' in t.dataset) {
      fecharFolha(); return opcoes.aoApagar();
    } else if ('ok' in t.dataset) {
      const q = ler();
      if (erroDe(q)) return;
      if (!confirmado) {
        const msg = avaliarSuspeito(food, q.g, await contextoSuspeito(food.id).catch(() => ({})));
        if (msg) {
          const el = $p('#suspeito');
          el.innerHTML = ic('triangle-alert', 'p') + ' ' + esc(msg); el.hidden = false;
          t.textContent = 'Lançar mesmo assim';
          vibrar([20, 40, 20]);
          confirmado = true;
          return;
        }
      }
      const refId = $p('[name=ref]').value;
      estado.config.ultimaQtd[food.id] = { g: q.g, porcao: q.porcao };
      salvarConfig();
      limparRascAoFechar = true;
      fecharFolha();
      return opcoes.aoConfirmar?.({ ...q, refId, planejado: $p('[name=planejado]').checked });
    } else return;
    atualizar();
  });
  painel.addEventListener('change', (e) => { if (e.target.name === 'porcao') substituir = true; atualizar(); });
  atualizar();
}

/** Edita as porções deste alimento (ficam salvas por alimento, substituindo as sugeridas). */
function editarPorcoes(food, atuais, voltar) {
  const linhas = (ps) => ps.map((p, i) => `<div class="linha" style="margin-bottom:8px" data-i="${i}">
      <input type="text" name="n${i}" value="${esc(p.nome)}" aria-label="Nome da porção">
      <input type="text" inputmode="decimal" name="g${i}" value="${fmtNum(p.g)}" style="flex:0 0 90px" aria-label="Gramas">
      <button type="button" class="ico" data-rem="${i}" aria-label="Remover">${ic('x')}</button></div>`).join('');
  let lista = atuais.map((p) => ({ nome: p.nome, g: p.g }));
  const painel = abrirFolha('Porções de ' + food.nome, `<p class="mudo">Nome e gramas de cada porção. Vale só para este alimento.</p>
    <div id="ps">${linhas(lista)}</div>
    <button type="button" class="btn bloco" data-novo>+ Nova porção</button>
    <p class="erro" id="erro"></p>
    <div class="linha"><button type="button" class="btn" data-restaurar>Restaurar sugeridas</button><button type="button" class="btn prim" data-salvar>Salvar</button></div>`,
  );
  const ler = () => lista.map((_, i) => ({ nome: painel.querySelector(`[name=n${i}]`).value.trim(), g: lerNumero(painel.querySelector(`[name=g${i}]`).value) }));
  painel.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.rem) { lista = ler(); lista.splice(Number(t.dataset.rem), 1); painel.querySelector('#ps').innerHTML = linhas(lista); }
    if ('novo' in t.dataset) { lista = ler(); lista.push({ nome: '', g: '' }); painel.querySelector('#ps').innerHTML = linhas(lista); }
    if ('restaurar' in t.dataset) { delete estado.config.porcoesUsuario[food.id]; salvarConfig(); voltar(); }
    if ('salvar' in t.dataset) {
      const ps = ler().filter((p) => p.nome || !isNaN(p.g));
      if (ps.some((p) => !p.nome || !(p.g > 0 && p.g <= 5000))) { painel.querySelector('#erro').textContent = 'Cada porção precisa de nome e gramas (0–5000).'; return; }
      estado.config.porcoesUsuario[food.id] = ps; salvarConfig();
      aviso('Porções salvas'); voltar();
    }
  });
}

/** Reabridor após recarga: restaura a tela de quantidade com o rascunho local salvo no kv. */
export async function reabrirQuantidade() {
  const r = await lerRascunho(CHAVE_RASC_QTD);
  if (!r?.food) return false;
  const data = r.data || estado.dataAtual;
  await folhaQuantidade(r.food, {
    titulo: r.titulo || undefined,
    botao: r.botao || 'Adicionar',
    g: r.g,
    porcao: r.porcao || null,
    refId: r.refId || estado.refeicaoAlvo,
    data,
    planejado: r.planejado,
    aoConfirmar: async ({ g, porcao, refId, planejado }) => {
      const ref = estado.config.refeicoes.find((x) => x.id === refId) || estado.config.refeicoes[0];
      if (!ref) return;
      const item = criarItem(r.food, g, porcao);
      if (planejado) item.planejado = true;
      const antes = await lerDia(data);
      const depois = adicionarItem(antes, ref.id, ref.nome, item);
      await gravarDia(depois);
      const sodioAl = verificarSodioAlto(antes, depois, { adicionados: [item] });
      registrarRecente(r.food.id);
      aviso(`${r.food.nome} (${fmtKcal(item.n.kcal)} kcal) → ${ref.nome}`, {
        sub: mensagemAlertaSodio(sodioAl),
        ms: sodioAl ? 5000 : 3000,
        acao: async () => { await gravarDia(antes); aviso('Desfeito'); },
      });
    },
  });
  return true;
}

registrarReabridor(ID_FOLHA_QUANTIDADE, reabrirQuantidade);
