// ui.js — utilidades de interface: folha (bottom sheet), avisos com "desfazer", topo, campos.

import { escapeHtml, fmtNum, lerNumero } from './utils.js';
import { ic } from './icones.js';
import { salvarRascunho, lerRascunho, apagarRascunho, marcarFolhaAberta, limparFolhaAberta, rascunhoPendente } from './rascunhos.js';

export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];
export const esc = escapeHtml;

/** Ícones das refeições padrão (refeições criadas pelo usuário usam o prato). */
export const ICONES_REF = {
  cafe: ic('coffee'), almoco: ic('utensils'), lanche: ic('apple'), jantar: ic('soup'), ceia: ic('moon-star'), outro: ic('utensils-crossed'),
};
export const iconeRef = (id) => ICONES_REF[id] || ICONES_REF.outro;

/** Ícones de interface mais usados (todos do sprite; ver DESIGN.md). */
export const ICONES = {
  lupa: ic('search', 'lupa'), gota: ic('droplet'), mais: ic('plus'), pontos: ic('ellipsis'), raio: ic('zap'),
  copiar: ic('copy'), camera: ic('camera'), voltar: ic('chevron-left'), avancar: ic('chevron-right'), fechar: ic('x'),
  lixo: ic('trash-2'), cima: ic('chevron-up'), baixo: ic('chevron-down'), codigo: ic('scan-barcode'),
};
export { ic };

// ---------- Topo ----------
export function topo(html) { $('#topo').innerHTML = html; }

// ---------- Folha ----------
// Histórico: abrir folha empilha um estado (o "voltar" do Android fecha a folha).
// Fechar por código faz history.back(); se outra folha abrir antes desse "voltar" chegar,
// o pushState espera por ele (senão o popstate fecharia a folha nova).
let aoFechar = null, voltaPendente = false, empilharDepois = false;

// Rascunho automático dos campos da folha (IndexedDB, local; apagado ao fechar a folha por qualquer caminho).
// Se o app for recarregado/morto com a folha aberta, o rascunho e a rota ficam guardados.
let rascId = null, rascTimer = null, rascInicial = null;
const CAMPOS = 'input:not([type=hidden]):not([type=file]):not([type=password]),select,textarea';
const chaveCampo = (el, i) => `${el.name || el.id || '#' + i}${el.type === 'radio' ? '=' + el.value : ''}`;
function lerCampos(painel) {
  const o = {};
  $$(CAMPOS, painel).forEach((el, i) => { o[chaveCampo(el, i)] = el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value; });
  return o;
}
function pintarCampos(painel, dados) {
  $$(CAMPOS, painel).forEach((el, i) => {
    const k = chaveCampo(el, i);
    if (!(k in dados)) return;
    if (el.type === 'checkbox' || el.type === 'radio') el.checked = !!dados[k]; else el.value = dados[k];
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Há folha aberta com campos alterados e ainda não concluídos? (usado para não recarregar o app) */
export function formularioSujo() {
  const p = $('#folha .painel');
  return !!(p && rascInicial && !$('#folha').hidden && !igual(lerCampos(p), rascInicial));
}
function salvarAgora() {
  clearTimeout(rascTimer); rascTimer = null;
  const p = $('#folha .painel');
  if (!rascId || !p || $('#folha').hidden || !rascInicial) return;
  const dados = lerCampos(p);
  // guarda também o estado inicial: só restaura na MESMA folha do MESMO item (títulos iguais não se misturam)
  if (!igual(dados, rascInicial)) salvarRascunho(rascId, { base: rascInicial, campos: dados });
}
const agendarSalvar = () => { clearTimeout(rascTimer); rascTimer = setTimeout(salvarAgora, 300); };
if (typeof document !== 'undefined') {   // fora do navegador (testes em Node) não há página
  document.addEventListener('input', (e) => { if (e.target.closest?.('#folha')) agendarSalvar(); });
  document.addEventListener('change', (e) => { if (e.target.closest?.('#folha')) agendarSalvar(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') salvarAgora(); });
  window.addEventListener('pagehide', salvarAgora);
}

// Telas podem registrar como reabrir uma folha (por id); reabrirPendente() usa isso após recarga.
const reabridores = new Map();
export const registrarReabridor = (id, fn) => reabridores.set(id, fn);
export { rascunhoPendente };
/** Reabre a folha que estava aberta quando o app recarregou (se a tela registrou como). Devolve true se reabriu. */
export async function reabrirPendente() {
  const p = await rascunhoPendente();
  const fn = p && reabridores.get(p.id);
  if (!fn) return false;
  fn();
  return true;
}

export function abrirFolha(titulo, corpoHtml, { fechar, foco = true, id } = {}) {
  const f = $('#folha');
  if (f.hidden) {
    if (voltaPendente) empilharDepois = true; else history.pushState({ folha: true }, '');
  }
  f.innerHTML = `<div class="painel"><button class="ico fechar" data-fechar aria-label="Fechar">${ICONES.fechar}</button>
    <h2>${esc(titulo)}</h2>${corpoHtml}</div>`;
  f.hidden = false;
  aoFechar = fechar || null;
  f.onclick = (e) => { if (e.target === f || e.target.closest('[data-fechar]')) fecharFolha(); };
  // foco: false evita abrir o teclado sozinho (ex.: leitor de código de barras)
  if (foco) setTimeout(() => f.querySelector('input:not([type=hidden]),select,button.prim')?.focus({ preventScroll: true }), 50);
  else document.activeElement?.blur?.();
  const painel = f.querySelector('.painel');
  clearTimeout(rascTimer); rascTimer = null;
  rascId = null; rascInicial = null;
  if ($$(CAMPOS, painel).length) {
    const meuId = rascId = id || `${titulo}@${location.hash || location.pathname}`;
    rascInicial = lerCampos(painel);
    marcarFolhaAberta({ id: meuId, rota: location.hash || location.pathname, titulo });
    lerRascunho(meuId).then((salvo) => {
      if (!salvo || rascId !== meuId || f.hidden || f.querySelector('.painel') !== painel) return;
      if (!salvo.campos || !igual(salvo.base, rascInicial)) return;   // rascunho de outro item com o mesmo título: ignora
      pintarCampos(painel, salvo.campos);
      const faixa = document.createElement('div');
      faixa.className = 'mudo';
      faixa.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin:4px 0 8px;font-size:.85rem';
      faixa.innerHTML = '<span>Rascunho recuperado</span><button type="button" style="min-height:44px;min-width:44px;padding:0 12px">Descartar</button>';
      faixa.querySelector('button').onclick = () => { pintarCampos(painel, rascInicial); apagarRascunho(meuId); faixa.remove(); };
      painel.querySelector('h2')?.after(faixa);
    });
  }
  return painel;
}
export function fecharFolha(daHistoria = false) {
  const f = $('#folha');
  if (f.hidden) return;
  if (rascId) { apagarRascunho(rascId); limparFolhaAberta(); }   // concluir ou cancelar: rascunho não serve mais
  clearTimeout(rascTimer); rascTimer = null; rascId = null; rascInicial = null;
  f.hidden = true; f.innerHTML = '';
  aoFechar?.(); aoFechar = null;
  if (!daHistoria && history.state?.folha) { voltaPendente = true; history.back(); }
}
if (typeof window !== 'undefined') window.addEventListener('popstate', () => {
  if (voltaPendente) {
    voltaPendente = false;
    if (empilharDepois) { empilharDepois = false; history.pushState({ folha: true }, ''); }
    return;
  }
  fecharFolha(true);                                            // botão voltar do Android fecha a folha
});

// ---------- Teclado virtual no celular ----------
const SELETOR_EDITAVEL = 'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]):not([type=reset]):not([type=file]):not([type=color]):not([type=hidden]), textarea, [contenteditable=""], [contenteditable="true"]';

/** Detecta teclado virtual aberto: campo editável focado + altura útil < 75% da referência. Pura. */
export function tecladoAberto({ vvHeight, innerHeight, alturaBase, focoEditavel }) {
  const ref = Math.max(alturaBase || 0, innerHeight || 0);
  const atual = vvHeight > 0 ? vvHeight : (innerHeight || 0);
  if (!(ref > 0 && atual > 0)) return false;
  return Boolean(focoEditavel) && atual < ref * 0.75;
}

let tecladoIniciado = false;
export function iniciarDetectorTeclado() {
  if (tecladoIniciado || typeof window === 'undefined' || typeof document === 'undefined') return;
  tecladoIniciado = true;
  const raiz = document.documentElement;
  const vv = window.visualViewport;
  let larguraRef = window.innerWidth || 0;
  let alturaBase = Math.max(window.innerHeight || 0, vv?.height || 0);
  let tBlur = null;

  const temFocoEditavel = () => {
    const el = document.activeElement;
    return !!el && !!el.matches?.(SELETOR_EDITAVEL);
  };

  const atualizar = () => {
    const w = window.innerWidth || 0;
    const h = window.innerHeight || 0;
    const vvH = vv?.height || h;
    const vvTop = vv?.offsetTop || 0;
    const foco = temFocoEditavel();

    if (Math.abs(w - larguraRef) > 40) {
      larguraRef = w;
      alturaBase = Math.max(h, vvH);
    } else if (!foco || Math.max(h, vvH) > alturaBase) {
      alturaBase = Math.max(h, vvH);
    }

    const aberto = tecladoAberto({ vvHeight: vvH, innerHeight: h, alturaBase, focoEditavel: foco });
    const offset = aberto ? Math.max(0, Math.round(h - (vvH + vvTop))) : 0;
    raiz.classList.toggle('teclado-aberto', aberto);
    raiz.style.setProperty('--kb-offset', `${offset}px`);
    raiz.style.setProperty('--vv-top', `${aberto ? Math.max(0, Math.round(vvTop)) : 0}px`);
  };

  vv?.addEventListener('resize', atualizar);
  vv?.addEventListener('scroll', atualizar);
  window.addEventListener('resize', atualizar);
  document.addEventListener('focusin', () => {
    if (tBlur) { clearTimeout(tBlur); tBlur = null; }
    atualizar();
  });
  document.addEventListener('focusout', () => {
    if (tBlur) clearTimeout(tBlur);
    tBlur = setTimeout(() => { tBlur = null; atualizar(); }, 60);
  });
  atualizar();
}

// ---------- Aviso ----------
let timerAviso = null;
let timerAvisoSaida = null;
let avisoRestanteMs = 3000;
let avisoInicioMs = 0;
let avisoGestosLigados = false;

/** Limiar horizontal para dispensar aviso por arrasto (distância ou velocidade). Pura. */
export function deveDispensarSwipe(dx, vx, largura = 320) {
  const limiar = Math.min(120, Math.max(72, (largura || 320) * 0.25));
  return Math.abs(dx) >= limiar || Math.abs(vx) >= 0.45;
}

/** Vibração leve de confirmação (desligável em Ajustes; ignorada se o aparelho não vibra). */
export function vibrar(ms = 10) {
  try { if (localStorage.getItem('vibrar') !== 'nao') navigator.vibrate?.(ms); } catch {}
}

function resetarEstiloAviso(a) {
  a.classList.remove('aviso-arrastando', 'aviso-saindo');
  a.style.transform = '';
  a.style.opacity = '';
}

function esconderAvisoAgora(a) {
  clearTimeout(timerAviso); timerAviso = null;
  clearTimeout(timerAvisoSaida); timerAvisoSaida = null;
  if (!a) return;
  a.hidden = true;
  resetarEstiloAviso(a);
}

function dispensarAvisoComSaida(a, dir = 0) {
  clearTimeout(timerAviso); timerAviso = null;
  clearTimeout(timerAvisoSaida); timerAvisoSaida = null;
  if (!a || a.hidden) return;
  a.classList.remove('aviso-arrastando');
  a.classList.add('aviso-saindo');
  if (dir) a.style.transform = `translateX(${dir * 115}%)`;
  a.style.opacity = '0';
  timerAvisoSaida = setTimeout(() => esconderAvisoAgora(a), 180);
}

function agendarFechamentoAviso(a, ms) {
  clearTimeout(timerAviso);
  avisoRestanteMs = ms;
  avisoInicioMs = Date.now();
  timerAviso = setTimeout(() => dispensarAvisoComSaida(a, 0), ms);
}

function ligarGestosAviso(a) {
  if (avisoGestosLigados || !a) return;
  avisoGestosLigados = true;
  let pid = null, x0 = 0, y0 = 0, t0 = 0, dx = 0, arrastando = false;
  a.addEventListener('pointerdown', (e) => {
    if (a.hidden || e.target.closest('button')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pid = e.pointerId; x0 = e.clientX; y0 = e.clientY; t0 = performance.now(); dx = 0; arrastando = false;
  });
  a.addEventListener('pointermove', (e) => {
    if (pid === null || e.pointerId !== pid) return;
    const ndx = e.clientX - x0;
    const ndy = e.clientY - y0;
    if (!arrastando) {
      if (Math.abs(ndx) < 8 || Math.abs(ndx) <= Math.abs(ndy)) return;
      arrastando = true;
      try { a.setPointerCapture(pid); } catch {}
      a.classList.add('aviso-arrastando');
      if (timerAviso) {
        clearTimeout(timerAviso); timerAviso = null;
        avisoRestanteMs = Math.max(900, avisoRestanteMs - (Date.now() - avisoInicioMs));
      }
    }
    dx = ndx;
    a.style.transform = `translateX(${dx}px)`;
    const ref = Math.max(180, (a.offsetWidth || 320) * 0.7);
    a.style.opacity = String(Math.max(0.2, 1 - Math.abs(dx) / ref));
  });
  const finalizar = (e) => {
    if (pid === null || e.pointerId !== pid) return;
    pid = null;
    if (!arrastando) return;
    arrastando = false;
    a.classList.remove('aviso-arrastando');
    const vx = dx / Math.max(1, performance.now() - t0);
    if (e.type === 'pointerup' && deveDispensarSwipe(dx, vx, a.offsetWidth || 320)) {
      dispensarAvisoComSaida(a, dx >= 0 ? 1 : -1);
    } else {
      a.style.transform = '';
      a.style.opacity = '';
      agendarFechamentoAviso(a, Math.max(1200, avisoRestanteMs));
    }
  };
  a.addEventListener('pointerup', finalizar);
  a.addEventListener('pointercancel', finalizar);
}

export function aviso(msg, { acao, rotulo = 'Desfazer', ms = 3000, sub = '' } = {}) {
  const a = $('#aviso');
  if (!a) return;
  ligarGestosAviso(a);
  if (acao && rotulo === 'Desfazer') vibrar(10);          // ação concluída (que pode ser desfeita)
  clearTimeout(timerAviso); timerAviso = null;
  clearTimeout(timerAvisoSaida); timerAvisoSaida = null;
  resetarEstiloAviso(a);
  a.innerHTML = `<span class="aviso-msg">${esc(msg)}${sub ? `<small class="aviso-sub">${esc(sub)}</small>` : ''}</span>${acao ? `<button type="button" class="aviso-acao">${esc(rotulo)}</button>` : ''}<button type="button" class="aviso-fechar" data-aviso-fechar aria-label="Fechar aviso">${ICONES.fechar}</button>`;
  a.hidden = false;
  if (acao) a.querySelector('.aviso-acao').onclick = () => { esconderAvisoAgora(a); acao(); };
  a.querySelector('[data-aviso-fechar]').onclick = () => dispensarAvisoComSaida(a, 0);
  agendarFechamentoAviso(a, ms);
}

// ---------- Seções retráteis (Configurações) ----------
export const CHAVE_SECOES_ABERTAS = 'cfgSecoesAbertas';

export function lerSecoesAbertas(storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  try {
    const raw = storage?.getItem(CHAVE_SECOES_ABERTAS);
    const obj = raw ? JSON.parse(raw) : {};
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
  } catch { return {}; }
}

export function definirSecaoAberta(chave, aberta, storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  if (!chave) return {};
  const atual = lerSecoesAbertas(storage);
  if (aberta) atual[chave] = true;
  else delete atual[chave];
  try { storage?.setItem(CHAVE_SECOES_ABERTAS, JSON.stringify(atual)); } catch {}
  return atual;
}

export function blocoRetratil({ id = '', chave, icone, titulo, resumo = '', corpo = '', aberto = false, inner = false, idResumo = '', oculto = false }) {
  const cls = inner ? 'cfg-det inner' : 'card cfg-det';
  const sumId = idResumo ? ` id="${esc(idResumo)}"` : '';
  return `<details class="${cls}"${id ? ` id="${esc(id)}"` : ''} data-cfg-det="${esc(chave)}"${aberto ? ' open' : ''}${oculto ? ' hidden' : ''}>
    <summary class="cfg-det-sum">
      <span class="cfg-det-ico" aria-hidden="true">${icone}</span>
      <span class="cfg-det-tit">
        <b>${esc(titulo)}</b>
        <small${sumId}>${esc(resumo)}</small>
      </span>
      <span class="cfg-det-seta" aria-hidden="true">${ic('chevron-down', 'p')}</span>
    </summary>
    <div class="cfg-det-corpo">${corpo}</div>
  </details>`;
}

iniciarDetectorTeclado();

// ---------- Diálogo ----------
/** Confirmação no padrão do app (substitui window.confirm). Resolve true/false; "voltar" do Android = cancelar. */
export function confirmar(texto, { titulo = 'Confirmar', ok = 'Confirmar', cancelar = 'Cancelar', perigo = false } = {}) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'dialogo';
    d.innerHTML = `<h2>${esc(titulo)}</h2><p>${esc(texto)}</p><div class="acoes">
      <button type="button" class="btn texto" value="nao">${esc(cancelar)}</button>
      <button type="button" class="btn texto${perigo ? ' perigo' : ''}" value="sim">${esc(ok)}</button></div>`;
    let feito = false;
    const fim = (v) => { if (feito) return; feito = true; if (d.open) d.close(); d.remove(); resolve(v); };
    d.addEventListener('click', (e) => {
      const b = e.target.closest('button[value]');
      if (b) fim(b.value === 'sim');
      else if (e.target === d) fim(false);                                 // toque fora = cancelar
    });
    d.addEventListener('close', () => fim(false));                         // "voltar"/Esc
    document.body.append(d);
    d.showModal();
    d.querySelector('[value=sim]').focus();
  });
}

// ---------- Componentes ----------
/** Linha de lista (1 ou 2 linhas). href → <a>; senão <button>. attrs: atributos extras já escapados. */
export function linhaLista({ icone = '', titulo, sub = '', fim = '', href = '', attrs = '' }) {
  const tag = href ? 'a' : 'button';
  return `<${tag} class="ll${sub ? ' duas' : ''}"${href ? ` href="${href}"` : ' type="button"'} ${attrs}>
    ${icone ? `<span class="ref-ico" aria-hidden="true">${icone}</span>` : ''}
    <span class="ll-txt">${titulo}${sub ? `<small>${sub}</small>` : ''}</span>
    <span class="ll-fim">${fim}${href ? ic('chevron-right') : ''}</span></${tag}>`;
}

/** Esqueleto de carregamento: tipos 'alto' (cartão grande), 'medio' (cartão) ou '' (linha de texto). */
export const esqueleto = (tipos = ['alto', 'medio', 'medio', '', '']) =>
  `<div class="esqueleto" aria-busy="true" aria-label="Carregando">${tipos.map((t) => `<i class="${t}"></i>`).join('')}</div>`;

// ---------- Dicas de uso (coachmark) ----------
// Cada dica aparece uma única vez (por aparelho), num balão apontando o elemento; some ao tocar em qualquer lugar.
const dicasVistas = () => { try { return JSON.parse(localStorage.getItem('dicasVistas') || '[]'); } catch { return []; } };
export const dicaVista = (chave) => dicasVistas().includes(chave);
function marcarDica(chave) {
  try { localStorage.setItem('dicasVistas', JSON.stringify([...new Set([...dicasVistas(), chave])])); } catch {}
}

/** Mostra a primeira dica ainda não vista cujo elemento existe e está visível. lista: [{ chave, el, texto }]. */
export function talvezDica(lista) {
  if (document.querySelector('.dica-balao') || !$('#folha').hidden) return;
  const d = lista.find((x) => x.el && !dicaVista(x.chave) && x.el.getBoundingClientRect().height);
  if (!d) return;
  marcarDica(d.chave);
  const r = d.el.getBoundingClientRect();
  const b = document.createElement('div');
  b.className = 'dica-balao';
  b.setAttribute('role', 'status');
  b.innerHTML = `${ic('lightbulb', 'p')}<span>${esc(d.texto)}</span>`;
  document.body.append(b);
  const embaixo = r.bottom + b.offsetHeight + 16 < innerHeight - 90;   // não cobre a barra inferior
  const x = Math.min(innerWidth - 12 - b.offsetWidth, Math.max(12, r.left + r.width / 2 - b.offsetWidth / 2));
  b.style.left = x + 'px';
  b.style.top = (embaixo ? r.bottom + 10 : r.top - b.offsetHeight - 10) + 'px';
  b.style.setProperty('--seta-x', Math.max(16, Math.min(b.offsetWidth - 16, r.left + r.width / 2 - x)) + 'px');
  b.classList.add(embaixo ? 'embaixo' : 'em-cima');
  const sumir = () => { b.classList.add('saindo'); setTimeout(() => b.remove(), 200); removeEventListener('pointerdown', sumir, true); removeEventListener('scroll', sumir, true); };
  setTimeout(() => { addEventListener('pointerdown', sumir, true); addEventListener('scroll', sumir, true); }, 300);
  setTimeout(sumir, 9000);
}

// ---------- Tamanho do texto ----------
export const ESCALAS_FONTE = [0.85, 0.92, 1, 1.08, 1.15, 1.22, 1.3];
/** Aplica a escala do texto (0,85× a 1,3×) na raiz; guardada por aparelho. */
export function aplicarEscalaFonte(v) {
  const n = Math.min(1.3, Math.max(0.85, Number(v) || 1));
  document.documentElement.style.setProperty('--escala-fonte', String(n));
  try { localStorage.setItem('escalaFonte', String(n)); } catch {}
  return n;
}

// ---------- Campos ----------
/** Campo numérico com botões −/+ (passo configurável). */
export function campoPasso(nome, valor, { passo = 1, rotulo = '', sufixo = '' } = {}) {
  return `<label class="campo"><span>${esc(rotulo)}</span><div class="passo">
    <button type="button" class="btn" data-passo="-${passo}" data-alvo="${nome}" aria-label="Diminuir">−</button>
    <input type="text" inputmode="decimal" name="${nome}" value="${fmtNum(valor)}" autocomplete="off">
    <button type="button" class="btn" data-passo="${passo}" data-alvo="${nome}" aria-label="Aumentar">+</button>
    ${sufixo ? `<span class="mudo">${esc(sufixo)}</span>` : ''}</div></label>`;
}

/** Liga os botões −/+ de um contêiner; chama aoMudar após cada mudança. */
export function ligarPassos(raiz, aoMudar) {
  raiz.addEventListener('click', (e) => {
    const b = e.target.closest('[data-passo]');
    if (!b) return;
    const inp = raiz.querySelector(`[name="${b.dataset.alvo}"]`);
    const atual = lerNumero(inp.value);
    const novo = Math.max(0, Math.round(((isNaN(atual) ? 0 : atual) + Number(b.dataset.passo)) * 100) / 100);
    inp.value = fmtNum(novo);
    aoMudar?.(inp);
  });
  raiz.addEventListener('input', (e) => { if (e.target.matches('input')) aoMudar?.(e.target); });
}

export const valorDe = (raiz, nome) => lerNumero(raiz.querySelector(`[name="${nome}"]`)?.value);

export function seg(nome, opcoes, atual) {
  return `<div class="seg" role="group" data-seg="${nome}">${opcoes.map(([v, r]) =>
    `<button type="button" data-v="${v}" aria-pressed="${v === atual}">${esc(r)}</button>`).join('')}</div>`;
}

// ---------- Arquivos ----------
/** Compartilha (Android: WhatsApp, Drive, e-mail…) ou baixa o arquivo. */
export async function entregarArquivo(blob, nome, titulo = nome) {
  const arq = new File([blob], nome, { type: blob.type });
  if (navigator.canShare?.({ files: [arq] })) {
    try { await navigator.share({ files: [arq], title: titulo }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = nome; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
