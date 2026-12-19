// mapa-muscular.js — mapa anatômico realista (frente e costas) estilo Hevy OLED.
// Combina icons/corpo-anatomia.png (900x783, preto puro) com overlay SVG em mix-blend-mode: screen
// para iluminar diretamente as fibras musculares sem perder a definição anatômica.

import { SUBMUSCULOS, SUBMUSCULO_POR_ID } from './exercicios.js';

const escAttr = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const IMG_W = 900;
const IMG_H = 783;
let renderSeq = 0;

// Coordenadas alinhadas pixel a pixel com icons/corpo-anatomia.png (frente cx=199, costas cx=698).
const FORMAS_FRENTE = {
  trap_sup: '<path d="M148 156 L181 138 L183 158 L138 164 Z"/><path d="M250 156 L217 138 L215 158 L260 164 Z"/>',
  delt_ant: '<path d="M110 172 Q128 160 143 175 L139 208 Q118 214 108 198 Z"/><path d="M288 172 Q270 160 255 175 L259 208 Q280 214 290 198 Z"/>',
  delt_lat: '<path d="M98 182 Q108 168 118 176 L112 222 Q94 220 94 202 Z"/><path d="M300 182 Q290 168 280 176 L286 222 Q304 220 304 202 Z"/>',
  peito_sup: '<path d="M132 169 L196 168 L196 196 L128 198 Q128 179 132 169 Z"/><path d="M266 169 L202 168 L202 196 L270 198 Q270 179 266 169 Z"/>',
  peito_med: '<path d="M128 198 L196 197 L196 228 L134 229 Q124 214 128 198 Z"/><path d="M270 198 L202 197 L202 228 L264 229 Q274 214 270 198 Z"/>',
  peito_inf: '<path d="M135 229 L196 228 L195 243 Q158 249 138 238 Z"/><path d="M263 229 L202 228 L203 243 Q240 249 260 238 Z"/>',
  biceps_longa: '<path d="M96 228 L112 226 L109 284 Q95 284 94 268 Z"/><path d="M302 228 L286 226 L289 284 Q303 284 304 268 Z"/>',
  biceps_curta: '<path d="M112 226 L128 220 L125 282 L109 284 Z"/><path d="M286 226 L270 220 L273 282 L289 284 Z"/>',
  braquial: '<ellipse cx="104" cy="292" rx="14" ry="12"/><ellipse cx="294" cy="292" rx="14" ry="12"/>',
  antebraco: '<path d="M92 302 L114 304 L88 386 L66 382 Z"/><path d="M306 302 L284 304 L310 386 L332 382 Z"/>',
  reto_abd: '<rect x="171" y="246" width="25" height="29" rx="7"/><rect x="202" y="246" width="25" height="29" rx="7"/><rect x="172" y="278" width="24" height="29" rx="7"/><rect x="202" y="278" width="24" height="29" rx="7"/><rect x="173" y="310" width="23" height="28" rx="7"/><rect x="202" y="310" width="23" height="28" rx="7"/><path d="M174 341 L196 341 L195 384 Q178 378 173 356 Z"/><path d="M224 341 L202 341 L203 384 Q220 378 225 356 Z"/>',
  obliquos: '<path d="M142 248 L169 250 L170 356 Q146 346 144 300 Z"/><path d="M256 248 L229 250 L228 356 Q252 346 254 300 Z"/>',
  adutores: '<path d="M168 394 L194 402 L180 518 Q162 496 164 446 Z"/><path d="M230 394 L204 402 L218 518 Q236 496 234 446 Z"/>',
  quad_reto: '<path d="M146 386 L172 396 L168 538 Q150 536 144 508 Z"/><path d="M252 386 L226 396 L230 538 Q248 536 254 508 Z"/>',
  quad_vastos: '<path d="M128 394 L147 390 L146 544 Q122 518 122 456 Z"/><path d="M270 394 L251 390 L252 544 Q276 518 276 456 Z"/>',
  pant_gastro: '<path d="M129 582 L156 582 L154 676 Q132 666 126 626 Z"/><path d="M269 582 L242 582 L244 676 Q266 666 272 626 Z"/>',
};

const FORMAS_COSTAS = {
  trap_sup: '<path d="M642 158 L690 134 L706 134 L754 158 L716 171 L680 171 Z"/>',
  trap_med: '<path d="M646 171 L750 171 L738 214 L658 214 Z"/>',
  trap_inf: '<path d="M666 214 L730 214 L698 294 Z"/>',
  romboides: '<path d="M640 182 L674 180 L680 236 L640 234 Z"/><path d="M756 182 L722 180 L716 236 L756 234 Z"/>',
  delt_post: '<path d="M604 178 Q622 162 646 176 L644 212 Q620 220 604 206 Z"/><path d="M792 178 Q774 162 750 176 L752 212 Q776 220 792 206 Z"/>',
  delt_lat: '<path d="M592 188 Q600 172 612 180 L610 226 Q594 226 592 208 Z"/><path d="M804 188 Q796 172 784 180 L786 226 Q802 226 804 208 Z"/>',
  latissimo: '<path d="M632 226 L682 232 L695 294 L668 338 L640 318 Q622 274 632 226 Z"/><path d="M764 226 L714 232 L701 294 L728 338 L756 318 Q774 274 764 226 Z"/>',
  eretores: '<rect x="668" y="290" width="27" height="76" rx="10"/><rect x="701" y="290" width="27" height="76" rx="10"/>',
  triceps_longa: '<path d="M606 220 L628 220 L624 294 L604 290 Z"/><path d="M790 220 L768 220 L772 294 L792 290 Z"/>',
  triceps_lat_med: '<path d="M586 224 L608 222 L606 288 L588 282 Z"/><path d="M810 224 L788 222 L790 288 L808 282 Z"/>',
  antebraco: '<path d="M588 302 L610 304 L584 386 L562 382 Z"/><path d="M808 302 L786 304 L812 386 L834 382 Z"/>',
  gluteo_med: '<path d="M634 358 L674 352 L670 390 L632 396 Z"/><path d="M762 358 L722 352 L726 390 L764 396 Z"/>',
  gluteo_max: '<path d="M630 384 Q664 368 696 392 L696 452 Q652 464 628 434 Z"/><path d="M766 384 Q732 368 700 392 L700 452 Q744 464 768 434 Z"/>',
  isquiotibiais: '<path d="M626 454 Q660 462 690 458 L680 562 L632 558 Q620 508 626 454 Z"/><path d="M770 454 Q736 462 706 458 L716 562 L764 558 Q776 508 770 454 Z"/>',
  pant_gastro: '<path d="M622 578 L668 580 L664 648 Q640 660 622 638 Z"/><path d="M774 578 L728 580 L732 648 Q756 660 774 638 Z"/>',
  pant_soleo: '<path d="M630 648 L662 648 L658 706 L634 706 Z"/><path d="M766 648 L734 648 L738 706 L762 706 Z"/>',
};

function estiloSub(estado, subId, destaques) {
  if (destaques && destaques[subId]) {
    const d = destaques[subId];
    if (d === 'primario_vermelho') {
      return { fill: 'rgba(239, 68, 68, 0.85)', op: '1', cls: 'fadigado', txt: 'músculo primário' };
    }
    if (d === 'primario' || d === 'ativo') {
      return { fill: 'rgba(26, 140, 255, 0.78)', op: '1', cls: 'ativo', txt: 'ativo nesta sessão' };
    }
    return { fill: 'rgba(56, 189, 248, 0.45)', op: '1', cls: 'secundario', txt: 'secundário' };
  }
  const s = estado?.[subId];
  if (!s) return { fill: 'transparent', op: '0', cls: 'neutro', txt: '100% recuperado' };
  if (s.status === 'fadigado') {
    return { fill: 'rgba(239, 68, 68, 0.72)', op: '1', cls: 'fadigado', txt: `${s.recuperacao}% recuperado (fadigado)` };
  }
  if (s.status === 'recuperando') {
    return { fill: 'rgba(245, 158, 11, 0.68)', op: '1', cls: 'recuperando', txt: `${s.recuperacao}% recuperado (recuperando)` };
  }
  if (s.series7d > 0) {
    return { fill: 'rgba(26, 140, 255, 0.48)', op: '1', cls: 'fresco', txt: `${s.recuperacao}% recuperado (${s.series7d} sér. 7d)` };
  }
  return { fill: 'rgba(142, 142, 147, 0.0)', op: '0', cls: 'neutro', txt: `${s.recuperacao}% recuperado (sem séries 7d)` };
}

function grupoSvg(estado, destaques, subId, formasHtml, lado = '') {
  const def = SUBMUSCULO_POR_ID[subId];
  const st = estiloSub(estado, subId, destaques);
  const nome = def ? def.nome : subId;
  const sufixo = lado ? ` (${lado})` : '';
  return `<g class="mm-reg ${st.cls}" data-sub="${escAttr(subId)}" role="button" tabindex="0" aria-label="${escAttr(`${nome}${sufixo}: ${st.txt}`)}" style="fill:${st.fill}">${formasHtml}</g>`;
}

/**
 * Gera HTML do mapa anatômico realista (Frente e Costas) sobre icons/corpo-anatomia.png.
 * @param {object} estadoFadiga - mapa retornado por calcularFadigaSubmusculos
 * @param {object} opts - { destaques, compacto, semLegenda }
 */
export function renderMapaMuscular(estadoFadiga, { destaques = null, compacto = false, semLegenda = false } = {}) {
  const filtroId = `mm-soft-${++renderSeq}`;
  const frente = Object.entries(FORMAS_FRENTE).map(([id, svg]) => grupoSvg(estadoFadiga, destaques, id, svg, 'frente')).join('');
  const costas = Object.entries(FORMAS_COSTAS).map(([id, svg]) => grupoSvg(estadoFadiga, destaques, id, svg, 'costas')).join('');

  const legenda = semLegenda ? '' : destaques
    ? `<div class="mm-legenda" aria-label="Legenda da sessão">
        <span><i class="sw ativo"></i>Primário</span>
        <span><i class="sw sec"></i>Secundário</span>
      </div>`
    : `<div class="mm-legenda" aria-label="Legenda de recuperação">
        <span><i class="sw ativo"></i>Ativo (recuperado)</span>
        <span><i class="sw recuperando"></i>Recuperando</span>
        <span><i class="sw fadigado"></i>Fadigado</span>
        <span><i class="sw neutro"></i>Descansado</span>
      </div>`;

  return `<div class="mm-wrap${compacto ? ' compacto' : ''}">
    <div class="mm-stage" role="group" aria-label="Mapa muscular frontal e posterior">
      <img class="mm-img" src="icons/corpo-anatomia.png" width="${IMG_W}" height="${IMG_H}" alt="" draggable="false">
      <svg class="mm-overlay" viewBox="0 0 ${IMG_W} ${IMG_H}" preserveAspectRatio="xMidYMid meet">
        <defs>
          <filter id="${filtroId}" x="-10%" y="-10%" width="120%" height="120%">
            <feGaussianBlur stdDeviation="4"/>
          </filter>
        </defs>
        <g filter="url(#${filtroId})">${frente}${costas}</g>
      </svg>
    </div>
    <div class="mm-lados" aria-hidden="true"><span>Frente</span><span>Costas</span></div>
    ${legenda}
  </div>`;
}

/** Miniatura anatômica compacta para a barra de métricas da sessão ativa (clique abre Distribuição muscular). */
export function renderMiniMapa(destaques = {}) {
  const frente = Object.entries(FORMAS_FRENTE).filter(([id]) => destaques[id])
    .map(([id, svg]) => `<g style="fill:${destaques[id] === 'primario' || destaques[id] === 'ativo' ? '#1a8cff' : '#38bdf8'}">${svg}</g>`).join('');
  const costas = Object.entries(FORMAS_COSTAS).filter(([id]) => destaques[id])
    .map(([id, svg]) => `<g style="fill:${destaques[id] === 'primario' || destaques[id] === 'ativo' ? '#1a8cff' : '#38bdf8'}">${svg}</g>`).join('');

  return `<span class="mm-mini" aria-hidden="true">
    <img src="icons/corpo-anatomia.png" alt="" draggable="false">
    <svg viewBox="0 0 ${IMG_W} ${IMG_H}" preserveAspectRatio="xMidYMid meet">${frente}${costas}</svg>
  </span>`;
}

/** Agrupa sub-regiões nos grandes grupos musculares (para lista limpa estilo Hevy Print 2). */
export function resumirPorGrupoMuscular(estadoFadiga, seriesSessao = null) {
  const grupos = {};
  for (const s of SUBMUSCULOS) {
    if (!grupos[s.grupo]) {
      grupos[s.grupo] = { grupo: s.grupo, recSoma: 0, qtd: 0, series7d: 0, seriesSessao: 0, piorRec: 100 };
    }
    const f = estadoFadiga?.[s.id];
    const rec = f ? f.recuperacao : 100;
    grupos[s.grupo].recSoma += rec;
    grupos[s.grupo].qtd += 1;
    grupos[s.grupo].series7d += f?.series7d || 0;
    grupos[s.grupo].piorRec = Math.min(grupos[s.grupo].piorRec, rec);
    if (seriesSessao && seriesSessao[s.id]) {
      grupos[s.grupo].seriesSessao += seriesSessao[s.id];
    }
  }
  return Object.values(grupos).map((g) => ({
    grupo: g.grupo,
    recuperacao: Math.round(g.recSoma / Math.max(1, g.qtd)),
    piorRec: g.piorRec,
    series7d: Math.round(g.series7d * 10) / 10,
    seriesSessao: Math.round(g.seriesSessao * 10) / 10,
    status: g.piorRec < 55 ? 'fadigado' : g.piorRec < 85 ? 'recuperando' : 'fresco',
  }));
}
