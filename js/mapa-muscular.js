// mapa-muscular.js — mapa anatômico 3D realista (frente e costas) estilo Hevy OLED.
// Correção de composição (v50-b):
// - Sem <filter>/<feGaussianBlur> dentro de SVG com mix-blend-mode: multiply (bug de camada preta em GPU Chromium/Android).
// - .mm-stage com isolation: isolate e camadas separadas: silhueta SVG fallback (z0) + PNG 3D (z1) + cor multiply (z2) + alvos de toque sem blend (z3).
// - Fallback automático (ligarFallbackMapa) se corpo-anatomia.png atrasar ou falhar: o boneco nunca fica todo preto.

import { SUBMUSCULOS, SUBMUSCULO_POR_ID } from './exercicios.js';

const escAttr = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const IMG_W = 900;
const IMG_H = 783;

// Coordenadas alinhadas pixel a pixel com icons/corpo-anatomia.png (frente cx=199, costas cx=698).
const FORMAS_FRENTE = {
  trap_sup: '<path d="M150 156 L181 138 L183 158 L140 165 Z"/><path d="M248 156 L217 138 L215 158 L258 165 Z"/>',
  delt_ant: '<path d="M111 174 Q129 162 142 176 L139 207 Q119 213 109 198 Z"/><path d="M287 174 Q269 162 256 176 L259 207 Q279 213 289 198 Z"/>',
  delt_lat: '<path d="M99 183 Q108 170 117 177 L112 221 Q95 219 95 202 Z"/><path d="M299 183 Q290 170 281 177 L286 221 Q303 219 303 202 Z"/>',
  peito_sup: '<path d="M133 170 L196 169 L196 196 L130 198 Q130 180 133 170 Z"/><path d="M265 170 L202 169 L202 196 L268 198 Q268 180 265 170 Z"/>',
  peito_med: '<path d="M130 198 L196 197 L196 227 L135 228 Q126 214 130 198 Z"/><path d="M268 198 L202 197 L202 227 L263 228 Q272 214 268 198 Z"/>',
  peito_inf: '<path d="M136 228 L196 227 L195 242 Q158 248 139 237 Z"/><path d="M262 228 L202 227 L203 242 Q240 248 259 237 Z"/>',
  biceps_longa: '<path d="M98 228 L112 226 L109 283 Q96 283 95 268 Z"/><path d="M300 228 L286 226 L289 283 Q302 283 303 268 Z"/>',
  biceps_curta: '<path d="M112 226 L127 221 L124 281 L109 283 Z"/><path d="M286 226 L271 221 L274 281 L289 283 Z"/>',
  braquial: '<ellipse cx="105" cy="292" rx="13" ry="11"/><ellipse cx="293" cy="292" rx="13" ry="11"/>',
  antebraco: '<path d="M93 302 L113 304 L88 384 L68 380 Z"/><path d="M305 302 L285 304 L310 384 L330 380 Z"/>',
  reto_abd: '<rect x="172" y="246" width="24" height="28" rx="6"/><rect x="202" y="246" width="24" height="28" rx="6"/><rect x="173" y="278" width="23" height="28" rx="6"/><rect x="202" y="278" width="23" height="28" rx="6"/><rect x="174" y="310" width="22" height="27" rx="6"/><rect x="202" y="310" width="22" height="27" rx="6"/><path d="M174 341 L196 341 L195 382 Q179 376 174 356 Z"/><path d="M224 341 L202 341 L203 382 Q219 376 224 356 Z"/>',
  obliquos: '<path d="M144 248 L169 250 L170 355 Q148 345 146 300 Z"/><path d="M254 248 L229 250 L228 355 Q250 345 252 300 Z"/>',
  adutores: '<path d="M169 394 L193 402 L180 516 Q164 494 166 446 Z"/><path d="M229 394 L205 402 L218 516 Q234 494 232 446 Z"/>',
  quad_reto: '<path d="M147 386 L172 396 L168 536 Q151 534 145 508 Z"/><path d="M251 386 L226 396 L230 536 Q247 534 253 508 Z"/>',
  quad_vastos: '<path d="M130 394 L147 390 L146 542 Q124 518 124 456 Z"/><path d="M268 394 L251 390 L252 542 Q274 518 274 456 Z"/>',
  pant_gastro: '<path d="M131 582 L155 582 L153 674 Q134 664 128 626 Z"/><path d="M267 582 L243 582 L245 674 Q264 664 270 626 Z"/>',
};

const FORMAS_COSTAS = {
  trap_sup: '<path d="M644 158 L690 135 L706 135 L752 158 L716 171 L680 171 Z"/>',
  trap_med: '<path d="M648 171 L748 171 L737 213 L659 213 Z"/>',
  trap_inf: '<path d="M667 213 L729 213 L698 292 Z"/>',
  romboides: '<path d="M642 182 L674 180 L680 235 L642 233 Z"/><path d="M754 182 L722 180 L716 235 L754 233 Z"/>',
  delt_post: '<path d="M605 179 Q622 163 645 176 L643 211 Q620 219 605 206 Z"/><path d="M791 179 Q774 163 751 176 L753 211 Q776 219 791 206 Z"/>',
  delt_lat: '<path d="M593 189 Q600 174 611 181 L609 225 Q595 225 593 208 Z"/><path d="M803 189 Q796 174 785 181 L787 225 Q801 225 803 208 Z"/>',
  latissimo: '<path d="M634 226 L682 232 L695 294 L668 337 L642 318 Q624 274 634 226 Z"/><path d="M762 226 L714 232 L701 294 L728 337 L754 318 Q772 274 762 226 Z"/>',
  eretores: '<rect x="669" y="290" width="26" height="75" rx="9"/><rect x="701" y="290" width="26" height="75" rx="9"/>',
  triceps_longa: '<path d="M607 220 L628 220 L624 292 L605 289 Z"/><path d="M789 220 L768 220 L772 292 L791 289 Z"/>',
  triceps_lat_med: '<path d="M588 224 L608 222 L606 286 L590 281 Z"/><path d="M808 224 L788 222 L790 286 L806 281 Z"/>',
  antebraco: '<path d="M590 302 L610 304 L585 384 L565 380 Z"/><path d="M806 302 L786 304 L811 384 L831 380 Z"/>',
  gluteo_med: '<path d="M636 358 L674 352 L670 390 L634 395 Z"/><path d="M760 358 L722 352 L726 390 L762 395 Z"/>',
  gluteo_max: '<path d="M632 384 Q664 368 696 392 L696 450 Q652 462 630 433 Z"/><path d="M764 384 Q732 368 700 392 L700 450 Q744 462 766 433 Z"/>',
  isquiotibiais: '<path d="M628 454 Q660 462 690 458 L680 560 L634 556 Q622 508 628 454 Z"/><path d="M768 454 Q736 462 706 458 L716 560 L762 556 Q774 508 768 454 Z"/>',
  pant_gastro: '<path d="M624 578 L668 580 L664 646 Q640 658 624 636 Z"/><path d="M772 578 L728 580 L732 646 Q756 658 772 636 Z"/>',
  pant_soleo: '<path d="M632 648 L662 648 L658 704 L636 704 Z"/><path d="M764 648 L734 648 L738 704 L760 704 Z"/>',
};

// Silhueta vetorial de segurança (z-index: 0): garante boneco visível mesmo antes de a imagem PNG carregar ou se ela falhar.
const SILHUETA_SVG = `<g class="mm-silhueta-corpo" fill="#3a3f4a" stroke="#525866" stroke-width="2" stroke-linejoin="round">
  <ellipse cx="199" cy="82" rx="34" ry="46"/>
  <rect x="180" y="120" width="38" height="32" rx="14"/>
  <path d="M138 158 L180 140 L218 140 L260 158 Q295 166 303 204 L309 288 L334 382 L346 432 Q342 444 328 440 L306 388 L278 296 L270 228 L258 264 L256 358 L272 414 L274 522 L266 604 L272 666 L262 728 L280 752 L240 756 L232 716 L224 612 L212 522 L203 422 L195 422 L186 522 L174 612 L166 716 L158 756 L118 752 L136 728 L126 666 L132 604 L124 522 L126 414 L142 358 L140 264 L128 228 L120 296 L92 388 L70 440 Q56 444 52 432 L64 382 L89 288 L95 204 Q103 166 138 158 Z"/>
  <ellipse cx="698" cy="80" rx="34" ry="44"/>
  <rect x="679" y="118" width="38" height="32" rx="14"/>
  <path d="M636 158 L679 138 L717 138 L760 158 Q796 166 804 204 L810 288 L835 382 L847 432 Q843 444 829 440 L807 388 L779 296 L769 228 L758 264 L756 358 L772 414 L772 522 L764 604 L770 666 L760 728 L776 752 L738 756 L730 716 L722 612 L710 522 L701 434 L695 434 L686 522 L674 612 L666 716 L658 756 L620 752 L636 728 L626 666 L632 604 L624 522 L624 414 L640 358 L638 264 L627 228 L617 296 L589 388 L567 440 Q553 444 549 432 L561 382 L586 288 L592 204 Q600 166 636 158 Z"/>
</g>`;

// Cores nítidas para multiply: preservam a definição 3D das fibras do PNG e continuam visíveis sobre a silhueta fallback.
function estiloSub(estado, subId, destaques) {
  if (destaques && destaques[subId]) {
    const d = destaques[subId];
    if (d === 'primario_vermelho') {
      return { fill: '#ff3b30', op: '1', cls: 'fadigado', txt: 'músculo primário' };
    }
    if (d === 'prioritario') {
      return { fill: '#0a84ff', op: '1', cls: 'ativo', txt: 'prioritário no projeto' };
    }
    if (d === 'primario' || d === 'ativo') {
      return { fill: '#008cff', op: '1', cls: 'ativo', txt: 'músculo primário' };
    }
    return { fill: '#7dd3fc', op: '0.92', cls: 'secundario', txt: 'músculo secundário' };
  }
  const s = estado?.[subId];
  if (!s) return { fill: '#ffffff', op: '0', cls: 'neutro', txt: '100% recuperado' };
  if (s.status === 'fadigado') {
    return { fill: '#ff3b30', op: '1', cls: 'fadigado', txt: `${s.recuperacao}% recuperado (fadigado)` };
  }
  if (s.status === 'recuperando') {
    return { fill: '#ff9f0a', op: '1', cls: 'recuperando', txt: `${s.recuperacao}% recuperado (recuperando)` };
  }
  if (s.series7d > 0) {
    return { fill: '#0a84ff', op: '0.95', cls: 'fresco', txt: `${s.recuperacao}% recuperado (${s.series7d} sér. 7d)` };
  }
  return { fill: '#ffffff', op: '0', cls: 'neutro', txt: `${s.recuperacao}% recuperado (descansado)` };
}

function camadaColorida(estado, destaques, subId, formasHtml) {
  const st = estiloSub(estado, subId, destaques);
  if (st.cls === 'neutro' || st.op === '0') return '';
  return `<g class="mm-cor ${st.cls}" style="fill:${st.fill};fill-opacity:${st.op};stroke:${st.fill};stroke-width:2;stroke-opacity:0.32;stroke-linejoin:round">${formasHtml}</g>`;
}

function camadaAlvo(estado, destaques, subId, formasHtml, lado = '') {
  const def = SUBMUSCULO_POR_ID[subId];
  const st = estiloSub(estado, subId, destaques);
  const nome = def ? def.nome : subId;
  const sufixo = lado ? ` (${lado})` : '';
  return `<g class="mm-reg ${st.cls}" data-sub="${escAttr(subId)}" role="button" tabindex="0" aria-label="${escAttr(`${nome}${sufixo}: ${st.txt}`)}">${formasHtml}</g>`;
}

/**
 * Gera HTML do mapa anatômico 3D realista (Frente e Costas) sobre icons/corpo-anatomia.png.
 * Sem SVG <filter> dentro de mix-blend-mode: multiply, com isolation: isolate e silhueta fallback embutida.
 */
export function renderMapaMuscular(estadoFadiga, { destaques = null, compacto = false, semLegenda = false, interativo = true } = {}) {
  const coresFrente = Object.entries(FORMAS_FRENTE).map(([id, svg]) => camadaColorida(estadoFadiga, destaques, id, svg)).join('');
  const coresCostas = Object.entries(FORMAS_COSTAS).map(([id, svg]) => camadaColorida(estadoFadiga, destaques, id, svg)).join('');
  const temCores = Boolean(coresFrente || coresCostas);

  const hitsHtml = interativo
    ? `<svg class="mm-hits" viewBox="0 0 ${IMG_W} ${IMG_H}" preserveAspectRatio="xMidYMid meet">
        ${Object.entries(FORMAS_FRENTE).map(([id, svg]) => camadaAlvo(estadoFadiga, destaques, id, svg, 'frente')).join('')}
        ${Object.entries(FORMAS_COSTAS).map(([id, svg]) => camadaAlvo(estadoFadiga, destaques, id, svg, 'costas')).join('')}
      </svg>`
    : '';

  const temVermelho = destaques && Object.values(destaques).includes('primario_vermelho');
  const legenda = semLegenda ? '' : destaques
    ? `<div class="mm-legenda" aria-label="Legenda muscular">
        <span><i class="sw ${temVermelho ? 'fadigado' : 'ativo'}"></i>Primário</span>
        <span><i class="sw sec"></i>Secundário</span>
      </div>`
    : `<div class="mm-legenda" aria-label="Legenda de recuperação">
        <span><i class="sw ativo"></i>Ativo</span>
        <span><i class="sw recuperando"></i>Recuperando</span>
        <span><i class="sw fadigado"></i>Fadigado</span>
        <span><i class="sw neutro"></i>Descansado</span>
      </div>`;

  return `<div class="mm-wrap${compacto ? ' compacto' : ''}">
    <div class="mm-stage" role="${interativo ? 'group' : 'img'}" aria-label="Mapa muscular frontal e posterior">
      <svg class="mm-silhueta" viewBox="0 0 ${IMG_W} ${IMG_H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${SILHUETA_SVG}</svg>
      <img class="mm-img" src="icons/corpo-anatomia.png" width="${IMG_W}" height="${IMG_H}" alt="" draggable="false" loading="eager" decoding="sync">
      ${temCores ? `<svg class="mm-overlay" viewBox="0 0 ${IMG_W} ${IMG_H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${coresFrente}${coresCostas}</svg>` : ''}
      ${hitsHtml}
    </div>
    ${compacto ? '' : '<div class="mm-lados" aria-hidden="true"><span>Frente</span><span>Costas</span></div>'}
    ${legenda}
  </div>`;
}

/** Miniatura anatômica compacta para a barra de métricas da sessão ativa (reflete fadiga ao vivo quando disponível). */
export function renderMiniMapa(destaques = {}, estadoFadiga = null) {
  const corSub = (id) => {
    const f = estadoFadiga?.[id];
    if (f) {
      if (f.status === 'fadigado') return '#ff3b30';
      if (f.status === 'recuperando') return '#ff9f0a';
      if (f.seriesSessao > 0) return '#0a84ff';
    }
    if (destaques?.[id]) {
      return destaques[id] === 'primario' || destaques[id] === 'ativo' ? '#008cff' : '#7dd3fc';
    }
    return '';
  };
  const frente = Object.entries(FORMAS_FRENTE)
    .map(([id, svg]) => { const c = corSub(id); return c ? `<g style="fill:${c}">${svg}</g>` : ''; })
    .join('');
  const costas = Object.entries(FORMAS_COSTAS)
    .map(([id, svg]) => { const c = corSub(id); return c ? `<g style="fill:${c}">${svg}</g>` : ''; })
    .join('');

  return `<span class="mm-mini" aria-hidden="true">
    <svg class="mm-silhueta" viewBox="0 0 ${IMG_W} ${IMG_H}" preserveAspectRatio="xMidYMid meet">${SILHUETA_SVG}</svg>
    <img src="icons/corpo-anatomia.png" width="${IMG_W}" height="${IMG_H}" alt="" draggable="false" loading="eager" decoding="sync">
    ${(frente || costas) ? `<svg class="mm-overlay" viewBox="0 0 ${IMG_W} ${IMG_H}" preserveAspectRatio="xMidYMid meet">${frente}${costas}</svg>` : ''}
  </span>`;
}

/**
 * Liga verificação e fallback da imagem PNG em todos os mapas musculares dentro de `raiz`.
 * Se o carregamento falhar (ex.: offline/cache corrompido/resposta HTML do SW), esconde o <img>
 * e ativa .mm-sem-img para destacar a silhueta anatômica vetorial + cores sem multiply.
 */
export function ligarFallbackMapa(raiz) {
  if (!raiz?.querySelectorAll) return;
  raiz.querySelectorAll('.mm-stage, .mm-mini').forEach((stage) => {
    const img = stage.querySelector('img');
    if (!img) { stage.classList.add('mm-sem-img'); return; }
    const marcarOk = () => {
      if (img.naturalWidth > 0) {
        stage.classList.add('mm-img-ok');
        stage.classList.remove('mm-sem-img');
        img.hidden = false;
      }
    };
    const marcarErro = () => {
      stage.classList.add('mm-sem-img');
      stage.classList.remove('mm-img-ok');
      img.hidden = true;
    };
    if (img.complete) {
      if (img.naturalWidth > 0) marcarOk();
      else marcarErro();
    } else {
      img.addEventListener('load', marcarOk, { once: true });
      img.addEventListener('error', marcarErro, { once: true });
    }
  });
}

/**
 * Ícone circular 3D anatômico do exercício (100% offline e uniforme).
 */
export function renderAvatarMuscular(def, tamanho = 44) {
  const subs = Object.entries(def?.submusculos || {}).sort((a, b) => b[1] - a[1]);
  const topId = subs[0]?.[0];
  const topDef = topId ? SUBMUSCULO_POR_ID[topId] : null;
  const ehCostas = topDef?.lado === 'costas';
  const ehInferior = topDef?.grupo === 'Pernas';
  const ehCore = topDef?.grupo === 'Core';
  const mapaFormas = ehCostas ? FORMAS_COSTAS : FORMAS_FRENTE;
  const prims = subs.filter(([, w]) => w >= 0.75).map(([id]) => id);
  const secs = subs.filter(([, w]) => w < 0.75 && w >= 0.35).map(([id]) => id);

  const camadas = [];
  for (const id of secs) {
    if (mapaFormas[id]) camadas.push(`<g style="fill:#7dd3fc">${mapaFormas[id]}</g>`);
  }
  for (const id of prims) {
    if (mapaFormas[id]) camadas.push(`<g style="fill:#ff3b30">${mapaFormas[id]}</g>`);
  }
  if (!camadas.length && topId && FORMAS_FRENTE[topId]) {
    camadas.push(`<g style="fill:#ff3b30">${FORMAS_FRENTE[topId]}</g>`);
  }

  const figX = ehCostas ? 515 : 16;
  const cropW = 365;
  let cropY = 125;
  let cropH = 365;
  if (ehInferior) {
    cropY = 345;
    cropH = 420;
  } else if (ehCore) {
    cropY = 180;
    cropH = 340;
  }

  const size = Number(tamanho) || 44;
  return `<div class="hv-ex-ava mm-ava" style="width:${size}px;height:${size}px" aria-hidden="true">
    <svg viewBox="${figX} ${cropY} ${cropW} ${cropH}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid meet">
      <rect x="${figX}" y="${cropY}" width="${cropW}" height="${cropH}" fill="#000"/>
      <image href="icons/corpo-anatomia.png" x="0" y="0" width="${IMG_W}" height="${IMG_H}"/>
      <g style="mix-blend-mode:multiply">${camadas.join('')}</g>
    </svg>
  </div>`;
}

/** Agrupa sub-regiões nos grandes grupos musculares (lista limpa estilo Hevy, incluindo fadiga ao vivo da sessão). */
export function resumirPorGrupoMuscular(estadoFadiga, seriesSessao = null, { porGrupoSessao = null, porGrupo7d = null } = {}) {
  const grupos = {};
  for (const s of SUBMUSCULOS) {
    if (!grupos[s.grupo]) {
      grupos[s.grupo] = { grupo: s.grupo, recSoma: 0, qtd: 0, series7d: 0, seriesSessao: 0, piorRec: 100, fadigaSessao: 0 };
    }
    const f = estadoFadiga?.[s.id];
    const rec = f ? f.recuperacao : 100;
    grupos[s.grupo].recSoma += rec;
    grupos[s.grupo].qtd += 1;
    grupos[s.grupo].series7d = Math.max(grupos[s.grupo].series7d, f?.series7d || 0);
    grupos[s.grupo].piorRec = Math.min(grupos[s.grupo].piorRec, rec);
    grupos[s.grupo].fadigaSessao = Math.max(grupos[s.grupo].fadigaSessao, Number(f?.fadigaSessao) || 0);
    if (seriesSessao && seriesSessao[s.id]) {
      grupos[s.grupo].seriesSessao = Math.max(grupos[s.grupo].seriesSessao, seriesSessao[s.id]);
    }
  }
  return Object.values(grupos).map((g) => {
    const s7 = porGrupo7d && g.grupo in porGrupo7d ? porGrupo7d[g.grupo] : g.series7d;
    const sSes = porGrupoSessao && g.grupo in porGrupoSessao ? porGrupoSessao[g.grupo] : g.seriesSessao;
    const recMedia = Math.round(g.recSoma / Math.max(1, g.qtd));
    return {
      grupo: g.grupo,
      recuperacao: recMedia,
      piorRec: g.piorRec,
      fadiga: Math.max(0, Math.min(100, 100 - g.piorRec)),
      fadigaMedia: Math.max(0, Math.min(100, 100 - recMedia)),
      fadigaSessao: Math.round(g.fadigaSessao),
      series7d: Math.round(s7 * 10) / 10,
      seriesSessao: Math.round(sSes * 10) / 10,
      status: g.piorRec < 55 ? 'fadigado' : g.piorRec < 85 ? 'recuperando' : 'fresco',
    };
  });
}
