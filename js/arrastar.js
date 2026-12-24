// arrastar.js — utilitário único de segurar e arrastar para reordenar cartões, abas e barra de navegação.
// Funciona em toque e mouse (Pointer Events), com vibração leve, sombra no item pego e rolagem automática perto da borda.
// Lógica pura `moverIndice` é testada em tests/run.js (sem DOM).

import { vibrar } from './ui.js';

/**
 * Move o item no índice `de` para `para` sem mutar a lista original.
 * Índices inválidos ou iguais devolvem uma cópia inalterada.
 */
export function moverIndice(lista, de, para) {
  if (!Array.isArray(lista)) return [];
  const copia = lista.slice();
  const n = copia.length;
  if (n < 2) return copia;
  const i = Math.trunc(Number(de));
  const j = Math.trunc(Number(para));
  if (!Number.isFinite(i) || !Number.isFinite(j)) return copia;
  if (i < 0 || i >= n || j < 0 || j >= n || i === j) return copia;
  const [item] = copia.splice(i, 1);
  copia.splice(j, 0, item);
  return copia;
}

const IGNORAR_PADRAO = 'input, textarea, select, [contenteditable], [data-nao-arrastar], .item, .item-wrap, .heroi-pags, .rv-chips, .semana button, canvas, svg[role="img"], .mf-chart, #g-peso, #g-gasto, #g-sem, #g-dobra, #g-comp, #g-circ, [data-rota="adicionar"], #btn-sync-nav, #btn-sync-dot, .nav-brand';

function ancestralRolavel(el, eixo) {
  let p = el?.parentElement;
  while (p && p !== document.body && p !== document.documentElement) {
    const cs = getComputedStyle(p);
    const podeY = (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && p.scrollHeight > p.clientHeight + 2;
    const podeX = (cs.overflowX === 'auto' || cs.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 2;
    if ((eixo === 'x' && podeX) || (eixo === 'y' && podeY)) return p;
    p = p.parentElement;
  }
  return null;
}

function detectarEixo(itens, container) {
  if (itens.length >= 2) {
    const a = itens[0].getBoundingClientRect();
    const b = itens[1].getBoundingClientRect();
    if (Math.abs(b.left - a.left) > Math.abs(b.top - a.top)) return 'x';
    return 'y';
  }
  const cs = getComputedStyle(container);
  return cs.display.includes('flex') && cs.flexDirection.startsWith('row') ? 'x' : 'y';
}

/**
 * Liga segurar (~400 ms) e arrastar em um contêiner.
 * Retorna uma função `desligar()` para remover os listeners.
 */
export function ligarArrastar(container, opts = {}) {
  if (!container || typeof window === 'undefined') return () => {};
  container._desligarArrastar?.();

  const {
    seletor = '[data-bloco]',
    idDe = (el) => el?.dataset?.bloco || el?.dataset?.aba || el?.dataset?.corpoAba || el?.dataset?.rota || el?.dataset?.id || '',
    ignorar = '',
    ignorarBotoesInternos = true,
    permitirBotoes = '',
    permitirEm = (el) => !el.matches?.('[data-rota="adicionar"]'),
    eixo: eixoOpt = 'auto',
    atrasoMs = 400,
    toleranciaPx = 10,
    aoReordenar = null,
    apenasFilhos = false,
    compactarAoArrastar = false,
  } = opts;

  const selIgnorar = ignorar ? `${IGNORAR_PADRAO}, ${ignorar}` : IGNORAR_PADRAO;

  let item = null;
  let pai = null;
  let irmaos = [];
  let ordemAntes = [];
  let timer = null;
  let ativo = false;
  let pid = null;
  let x0 = 0, y0 = 0, xAtual = 0, yAtual = 0;
  let eixo = 'y';
  let scrollEl = null;
  let rafScroll = 0;
  let bloqueioClique = false;
  let itemBase = { left: 0, top: 0 };

  const listarIrmaos = (p) => [...p.children].filter((el) => el.matches?.(seletor) && !el.hidden && el.offsetParent !== null);

  const pararScroll = () => {
    if (rafScroll) { cancelAnimationFrame(rafScroll); rafScroll = 0; }
  };

  const atualizarPosicao = (permitirTroca = true) => {
    if (!item || !ativo) return;
    if (!container.isConnected) { finalizar(true); return; }
    const dx = xAtual - x0;
    const dy = yAtual - y0;
    item.style.transform = eixo === 'x'
      ? `translate3d(${dx}px, 0, 0) scale(1.02)`
      : `translate3d(0, ${dy}px, 0) scale(1.02)`;

    if (!permitirTroca) return;

    // Compara o centro visual do item arrastado com o ponto médio dos irmãos para trocar de lugar
    const lista = listarIrmaos(pai);
    const idxAtual = lista.indexOf(item);
    if (idxAtual < 0) return;

    let novoIdx = idxAtual;
    if (eixo === 'x') {
      const centroX = itemBase.left + item.offsetWidth / 2 + dx;
      const ant = lista[idxAtual - 1];
      const prox = lista[idxAtual + 1];
      if (ant) {
        const r = ant.getBoundingClientRect();
        if (centroX < r.left + r.width / 2) novoIdx = idxAtual - 1;
      }
      if (prox && novoIdx === idxAtual) {
        const r = prox.getBoundingClientRect();
        if (centroX > r.left + r.width / 2) novoIdx = idxAtual + 1;
      }
    } else {
      const centroY = itemBase.top + item.offsetHeight / 2 + dy;
      const ant = lista[idxAtual - 1];
      const prox = lista[idxAtual + 1];
      if (ant) {
        const r = ant.getBoundingClientRect();
        if (centroY < r.top + r.height / 2) novoIdx = idxAtual - 1;
      }
      if (prox && novoIdx === idxAtual) {
        const r = prox.getBoundingClientRect();
        if (centroY > r.top + r.height / 2) novoIdx = idxAtual + 1;
      }
    }

    if (novoIdx !== idxAtual) {
      const alvo = lista[novoIdx];
      const antesRect = item.getBoundingClientRect();
      if (novoIdx < idxAtual) alvo.before(item);
      else alvo.after(item);
      // Ajusta âncora (x0/y0) para manter o item colado ao dedo/mouse após a troca no DOM
      const prevStyle = item.style.transform;
      item.style.transform = 'none';
      const semTransform = item.getBoundingClientRect();
      x0 += semTransform.left - itemBase.left;
      y0 += semTransform.top - itemBase.top;
      itemBase = { left: semTransform.left, top: semTransform.top };
      item.style.transform = prevStyle;
      item.style.transform = eixo === 'x'
        ? `translate3d(${xAtual - x0}px, 0, 0) scale(1.02)`
        : `translate3d(0, ${yAtual - y0}px, 0) scale(1.02)`;
      if (antesRect.left !== semTransform.left || antesRect.top !== semTransform.top) vibrar(6);
    }
  };

  const passoScroll = () => {
    if (!ativo || !container.isConnected) {
      rafScroll = 0;
      if (ativo) finalizar(true);
      return;
    }
    const margem = 64;
    const velMax = 12;
    let delta = 0;
    if (eixo === 'y') {
      const topLim = scrollEl ? scrollEl.getBoundingClientRect().top : 0;
      const botLim = scrollEl ? scrollEl.getBoundingClientRect().bottom : window.innerHeight;
      if (yAtual < topLim + margem) delta = -Math.ceil(((topLim + margem - yAtual) / margem) * velMax);
      else if (yAtual > botLim - margem) delta = Math.ceil(((yAtual - (botLim - margem)) / margem) * velMax);
      if (delta !== 0) {
        const antes = scrollEl ? scrollEl.scrollTop : window.scrollY;
        if (scrollEl) scrollEl.scrollTop += delta;
        else window.scrollBy(0, delta);
        const aplicado = (scrollEl ? scrollEl.scrollTop : window.scrollY) - antes;
        if (aplicado !== 0) {
          y0 -= aplicado;
          itemBase.top -= aplicado;
          atualizarPosicao();
        }
      }
    } else if (scrollEl) {
      const r = scrollEl.getBoundingClientRect();
      if (xAtual < r.left + margem) delta = -Math.ceil(((r.left + margem - xAtual) / margem) * velMax);
      else if (xAtual > r.right - margem) delta = Math.ceil(((xAtual - (r.right - margem)) / margem) * velMax);
      if (delta !== 0) {
        const antes = scrollEl.scrollLeft;
        scrollEl.scrollLeft += delta;
        const aplicado = scrollEl.scrollLeft - antes;
        if (aplicado !== 0) {
          x0 -= aplicado;
          itemBase.left -= aplicado;
          atualizarPosicao();
        }
      }
    }
    rafScroll = requestAnimationFrame(passoScroll);
  };

  const comecar = () => {
    if (!item || ativo) return;
    if (!container.isConnected || !item.isConnected) { finalizar(true); return; }
    pai = item.parentElement;
    if (!pai) return;
    irmaos = listarIrmaos(pai);
    if (irmaos.length < 2) { item = null; return; }
    ordemAntes = irmaos.map(idDe);
    ativo = true;
    eixo = eixoOpt === 'auto' ? detectarEixo(irmaos, pai) : eixoOpt;
    scrollEl = ancestralRolavel(pai, eixo);
    item.classList.add('arrastando-item');
    container.classList.add('arrastar-ativo');
    if (compactarAoArrastar && eixo === 'y') {
      const rComp = item.getBoundingClientRect();
      const deltaCentro = (rComp.top + rComp.height / 2) - yAtual;
      if (Math.abs(deltaCentro) > 4) {
        if (scrollEl) scrollEl.scrollTop += deltaCentro;
        else window.scrollBy(0, deltaCentro);
      }
      const rPos = item.getBoundingClientRect();
      itemBase = { left: rPos.left, top: rPos.top };
      // Ancora em yAtual para impedir qualquer troca espontânea antes do usuário mover o dedo
      y0 = yAtual;
    } else {
      const r = item.getBoundingClientRect();
      itemBase = { left: r.left, top: r.top };
    }
    try { if (pid != null) container.setPointerCapture(pid); } catch {}
    vibrar(14);
    atualizarPosicao(false);
    pararScroll();
    rafScroll = requestAnimationFrame(passoScroll);
  };

  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const alvoEl = e.target;
    if (alvoEl.closest?.('input, textarea, select, [contenteditable]')) return;
    const candidato = alvoEl.closest?.(seletor);
    if (!candidato || !container.contains(candidato)) return;
    if (apenasFilhos && candidato.parentElement !== container) return;
    if (!permitirEm(candidato)) return;

    // Se o toque começou num elemento explicitamente ignorado (ex.: .item, gráfico, botão Adicionar)
    const ig = alvoEl.closest?.(selIgnorar);
    if (ig && ig !== candidato && candidato.contains(ig)) return;
    if (ig === candidato) return;

    // Em cartões/blocos, não inicia arraste a partir de botões/links internos (salvo exceções como o título do exercício)
    if (ignorarBotoesInternos) {
      const btnInt = alvoEl.closest?.('button, a, label, summary');
      const btnPermitido = btnInt && permitirBotoes && btnInt.matches?.(permitirBotoes);
      if (btnInt && !btnPermitido && btnInt !== candidato && candidato.contains(btnInt)) return;
    }

    const irmaosPot = candidato.parentElement ? listarIrmaos(candidato.parentElement) : [];
    if (irmaosPot.length < 2) return;

    clearTimeout(timer);
    item = candidato;
    pid = e.pointerId;
    x0 = e.clientX;
    y0 = e.clientY;
    xAtual = x0;
    yAtual = y0;
    ativo = false;
    timer = setTimeout(comecar, atrasoMs);
  };

  const onPointerMove = (e) => {
    if (!item || (pid != null && e.pointerId !== pid)) return;
    xAtual = e.clientX;
    yAtual = e.clientY;
    if (!ativo) {
      if (Math.hypot(xAtual - x0, yAtual - y0) > toleranciaPx) {
        clearTimeout(timer);
        timer = null;
        item = null;
        pid = null;
      }
      return;
    }
    e.preventDefault();
    atualizarPosicao();
  };

  const finalizar = (cancelado = false) => {
    clearTimeout(timer);
    timer = null;
    pararScroll();
    if (item && ativo) {
      const el = item;
      el.classList.remove('arrastando-item');
      el.style.transform = '';
      container.classList.remove('arrastar-ativo');
      bloqueioClique = true;
      setTimeout(() => { bloqueioClique = false; }, 380);
      try { if (pid != null) container.releasePointerCapture?.(pid); } catch {}
      if (!cancelado && pai) {
        const ordemDepois = listarIrmaos(pai).map(idDe);
        const mudou = ordemDepois.length === ordemAntes.length && ordemDepois.some((id, i) => id !== ordemAntes[i]);
        if (mudou) {
          aoReordenar?.(ordemDepois, {
            id: idDe(el),
            de: ordemAntes.indexOf(idDe(el)),
            para: ordemDepois.indexOf(idDe(el)),
          });
        }
      }
    }
    item = null;
    pai = null;
    irmaos = [];
    ativo = false;
    pid = null;
  };

  const onPointerUp = () => finalizar(false);
  const onPointerCancel = () => finalizar(true);
  const onTouchMove = (e) => { if (ativo && e.cancelable) e.preventDefault(); };
  const onClickCapture = (e) => {
    if (bloqueioClique) {
      e.preventDefault();
      e.stopPropagation();
      bloqueioClique = false;
    }
  };
  const onContextMenu = (e) => {
    if (ativo || (item && !e.target.closest?.('input, textarea, [contenteditable]'))) e.preventDefault();
  };

  container.addEventListener('pointerdown', onPointerDown);
  container.addEventListener('pointermove', onPointerMove);
  container.addEventListener('pointerup', onPointerUp);
  container.addEventListener('pointercancel', onPointerCancel);
  container.addEventListener('touchmove', onTouchMove, { passive: false });
  container.addEventListener('click', onClickCapture, true);
  container.addEventListener('contextmenu', onContextMenu);

  const desligar = () => {
    finalizar(true);
    container.removeEventListener('pointerdown', onPointerDown);
    container.removeEventListener('pointermove', onPointerMove);
    container.removeEventListener('pointerup', onPointerUp);
    container.removeEventListener('pointercancel', onPointerCancel);
    container.removeEventListener('touchmove', onTouchMove);
    container.removeEventListener('click', onClickCapture, true);
    container.removeEventListener('contextmenu', onContextMenu);
    if (container._desligarArrastar === desligar) delete container._desligarArrastar;
  };
  container._desligarArrastar = desligar;
  return desligar;
}
