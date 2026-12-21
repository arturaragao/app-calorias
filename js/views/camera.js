// views/camera.js — câmera traseira direta em tela cheia via getUserMedia, com fallback para <input type="file">.

import { ic } from '../icones.js';
import { esc } from '../ui.js';

let overlayAtivo = null;

/** Fecha qualquer câmera aberta e encerra todas as trilhas de vídeo. */
export function fecharCameraTraseira() {
  if (!overlayAtivo) return;
  try { overlayAtivo.fechar(); } catch {}
}

/**
 * Abre a câmera traseira diretamente (exact: 'environment' → ideal: 'environment').
 * Se não houver getUserMedia ou permissão, aciona `fallbackInput?.click()`.
 */
export function abrirCameraTraseira({ titulo = 'Câmera', aoCapturar, fallbackInput = null } = {}) {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof document === 'undefined') {
    fallbackInput?.click();
    return false;
  }
  fecharCameraTraseira();

  let stream = null;
  let facing = 'environment';
  let fechado = false;
  let seqInicio = 0;

  const el = document.createElement('div');
  el.className = 'cam-overlay';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', titulo);
  el.innerHTML = `
    <div class="cam-topo">
      <span class="cam-titulo">${esc(titulo)}</span>
      <div class="cam-topo-acoes">
        <button type="button" class="ico cam-btn-topo" data-cam-virar aria-label="Inverter câmera">${ic('rotate-ccw')}</button>
        <button type="button" class="ico cam-btn-topo" data-cam-fechar aria-label="Fechar câmera">${ic('x')}</button>
      </div>
    </div>
    <div class="cam-palco">
      <video class="cam-video" autoplay playsinline muted></video>
      <p class="cam-aviso" data-cam-aviso hidden></p>
    </div>
    <div class="cam-rodape">
      <button type="button" class="cam-disparo" data-cam-shot aria-label="Tirar foto"></button>
    </div>`;

  const video = el.querySelector('.cam-video');
  const avisoEl = el.querySelector('[data-cam-aviso]');
  const btnShot = el.querySelector('[data-cam-shot]');

  const pararStream = (s = stream) => {
    if (s) {
      s.getTracks().forEach((t) => { try { t.stop(); } catch {} });
      if (s === stream) stream = null;
    }
    if (s === stream && video) video.srcObject = null;
  };

  const aoSair = () => fechar(false);

  const fechar = (usarFallback = false) => {
    if (fechado) return;
    fechado = true;
    seqInicio++;
    pararStream();
    if (video) video.srcObject = null;
    window.removeEventListener('popstate', aoSair);
    window.removeEventListener('hashchange', aoSair);
    window.removeEventListener('pagehide', aoSair);
    el.remove();
    if (overlayAtivo?.el === el) overlayAtivo = null;
    if (usarFallback) fallbackInput?.click();
  };

  const iniciar = async (modo) => {
    const minha = ++seqInicio;
    pararStream();
    if (video) video.srcObject = null;
    if (avisoEl) avisoEl.hidden = true;
    const tentativaExact = modo === 'environment'
      ? { video: { facingMode: { exact: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }
      : { video: { facingMode: { exact: 'user' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false };
    const tentativaIdeal = { video: { facingMode: { ideal: modo }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false };
    let novoStream = null;
    try {
      novoStream = await navigator.mediaDevices.getUserMedia(tentativaExact);
    } catch {
      try {
        novoStream = await navigator.mediaDevices.getUserMedia(tentativaIdeal);
      } catch {
        if (!fechado && minha === seqInicio) fechar(true);
        return;
      }
    }
    if (fechado || minha !== seqInicio) {
      pararStream(novoStream);
      return;
    }
    stream = novoStream;
    video.srcObject = stream;
    try { await video.play(); } catch {}
  };

  const capturar = () => {
    if (fechado || !video.videoWidth || !video.videoHeight) return;
    btnShot.disabled = true;
    const c = document.createElement('canvas');
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    const ctx = c.getContext('2d');
    if (facing === 'user') {
      ctx.translate(c.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, c.width, c.height);
    c.toBlob((blob) => {
      if (!blob) {
        btnShot.disabled = false;
        if (avisoEl) { avisoEl.textContent = 'Não consegui capturar a imagem. Tente novamente.'; avisoEl.hidden = false; }
        return;
      }
      fechar(false);
      aoCapturar?.(blob);
    }, 'image/jpeg', 0.88);
  };

  el.onclick = (e) => {
    if (e.target.closest('[data-cam-fechar]')) return fechar(false);
    if (e.target.closest('[data-cam-virar]')) {
      facing = facing === 'environment' ? 'user' : 'environment';
      return iniciar(facing);
    }
    if (e.target.closest('[data-cam-shot]')) return capturar();
  };

  window.addEventListener('popstate', aoSair);
  window.addEventListener('hashchange', aoSair);
  window.addEventListener('pagehide', aoSair);
  document.body.appendChild(el);
  overlayAtivo = { el, fechar };
  iniciar(facing);
  return true;
}

/**
 * Helper: intercepta clique no <label> de câmera (com <input capture="environment">)
 * para abrir a câmera traseira direta via getUserMedia, mantendo o <input> como fallback.
 */
export function ligarBotaoCamera(labelEl, { titulo = 'Câmera', aoCapturar } = {}) {
  if (!labelEl || !aoCapturar) return;
  const input = labelEl.querySelector('input[type="file"]');
  labelEl.addEventListener('click', (e) => {
    if (e.target === input) return; // clique programático do fallback
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      e.preventDefault();
      abrirCameraTraseira({ titulo, aoCapturar, fallbackInput: input });
    }
  });
}
