// mapa-muscular.js — mapa anatômico SVG interativo (frente e costas) em tons pastéis do Kit UI v3.
// Acessível: cor + rótulo textual + regiões clicáveis com teclado (role="button", tabindex="0").

import { SUBMUSCULO_POR_ID } from './exercicios.js';

function estiloSub(estado, subId) {
  const s = estado?.[subId];
  if (!s) return { fill: 'var(--pedra-bg)', stroke: 'var(--pedra-ink)', dash: '', cls: 'neutro', rec: 100 };
  if (s.status === 'fadigado') return { fill: 'var(--cereja-mid)', stroke: 'var(--cereja-ink)', dash: '', cls: 'fadigado', rec: s.recuperacao };
  if (s.status === 'recuperando') return { fill: 'var(--pessego-mid)', stroke: 'var(--pessego-ink)', dash: '', cls: 'recuperando', rec: s.recuperacao };
  if (s.series7d < s.mev) return { fill: 'var(--pedra-bg)', stroke: 'var(--pedra-ink)', dash: '3 2', cls: 'baixo', rec: s.recuperacao };
  return { fill: 'var(--salvia-mid)', stroke: 'var(--salvia-ink)', dash: '', cls: 'fresco', rec: s.recuperacao };
}

function regiao(estado, subId, formasHtml) {
  const def = SUBMUSCULO_POR_ID[subId];
  const st = estiloSub(estado, subId);
  const nome = def ? def.nome : subId;
  const label = `${nome}: ${st.rec}% recuperado (${st.cls === 'baixo' ? 'abaixo da meta semanal' : st.cls})`;
  const dashAttr = st.dash ? ` stroke-dasharray="${st.dash}"` : '';
  return `<g class="mm-reg ${st.cls}" data-sub="${subId}" role="button" tabindex="0" aria-label="${label}" style="fill:${st.fill};stroke:${st.stroke}"${dashAttr}>${formasHtml}</g>`;
}

/** Gera HTML do par de silhuetas (Frente e Costas) em SVG responsivo. */
export function renderMapaMuscular(estadoFadiga, { vista = 'ambos' } = {}) {
  const frente = `<svg class="mm-svg" viewBox="0 0 180 340" role="img" aria-label="Mapa muscular frontal">
    <!-- silhueta neutra cabeça/mãos/pés -->
    <g class="mm-base" aria-hidden="true">
      <ellipse cx="90" cy="24" rx="14" ry="17"/>
      <rect x="82" y="39" width="16" height="14" rx="4"/>
      <ellipse cx="22" cy="174" rx="6" ry="10"/>
      <ellipse cx="158" cy="174" rx="6" ry="10"/>
      <ellipse cx="70" cy="322" rx="10" ry="6"/>
      <ellipse cx="110" cy="322" rx="10" ry="6"/>
    </g>
    ${regiao(estadoFadiga, 'trap_sup', '<path d="M62 56 L82 46 L82 58 L54 64 Z"/><path d="M118 56 L98 46 L98 58 L126 64 Z"/>')}
    ${regiao(estadoFadiga, 'delt_ant', '<ellipse cx="48" cy="70" rx="11" ry="11"/><ellipse cx="132" cy="70" rx="11" ry="11"/>')}
    ${regiao(estadoFadiga, 'delt_lat', '<path d="M36 68 Q31 76 35 88 L42 84 L41 72 Z"/><path d="M144 68 Q149 76 145 88 L138 84 L139 72 Z"/>')}
    ${regiao(estadoFadiga, 'peito_sup', '<path d="M58 64 L88 62 L88 73 L58 76 Z"/><path d="M122 64 L92 62 L92 73 L122 76 Z"/>')}
    ${regiao(estadoFadiga, 'peito_med', '<path d="M56 76 L88 74 L88 92 L58 92 Z"/><path d="M124 76 L92 74 L92 92 L122 92 Z"/>')}
    ${regiao(estadoFadiga, 'peito_inf', '<path d="M59 92 L88 92 L87 101 Q72 103 61 98 Z"/><path d="M121 92 L92 92 L93 101 Q108 103 119 98 Z"/>')}
    ${regiao(estadoFadiga, 'biceps_longa', '<path d="M35 90 Q31 108 35 126 L42 126 L43 90 Z"/><path d="M145 90 Q149 108 145 126 L138 126 L137 90 Z"/>')}
    ${regiao(estadoFadiga, 'biceps_curta', '<path d="M43 90 L50 90 L50 124 L42 126 Z"/><path d="M137 90 L130 90 L130 124 L138 126 Z"/>')}
    ${regiao(estadoFadiga, 'braquial', '<rect x="33" y="122" width="14" height="10" rx="3"/><rect x="133" y="122" width="14" height="10" rx="3"/>')}
    ${regiao(estadoFadiga, 'antebraco', '<path d="M30 132 L44 132 L34 166 L22 164 Z"/><path d="M150 132 L136 132 L146 166 L158 164 Z"/>')}
    ${regiao(estadoFadiga, 'reto_abd', '<rect x="76" y="103" width="13" height="14" rx="3"/><rect x="91" y="103" width="13" height="14" rx="3"/><rect x="76" y="119" width="13" height="14" rx="3"/><rect x="91" y="119" width="13" height="14" rx="3"/><rect x="76" y="135" width="13" height="14" rx="3"/><rect x="91" y="135" width="13" height="14" rx="3"/><path d="M77 151 L89 151 L89 170 Q80 166 76 156 Z"/><path d="M103 151 L91 151 L91 170 Q100 166 104 156 Z"/>')}
    ${regiao(estadoFadiga, 'obliquos', '<path d="M59 102 L74 104 L74 154 L63 148 Q58 126 59 102 Z"/><path d="M121 102 L106 104 L106 154 L117 148 Q122 126 121 102 Z"/>')}
    ${regiao(estadoFadiga, 'adutores', '<path d="M78 176 L88 184 L82 238 L72 222 Z"/><path d="M102 176 L92 184 L98 238 L108 222 Z"/>')}
    ${regiao(estadoFadiga, 'quad_reto', '<path d="M62 174 L76 176 L72 238 L61 236 Z"/><path d="M118 174 L104 176 L108 238 L119 236 Z"/>')}
    ${regiao(estadoFadiga, 'quad_vastos', '<path d="M54 174 Q48 208 58 246 L67 244 L63 176 Z"/><path d="M126 174 Q132 208 122 246 L113 244 L117 176 Z"/>')}
    ${regiao(estadoFadiga, 'pant_gastro', '<path d="M58 256 L77 256 L74 308 L63 308 Z"/><path d="M122 256 L103 256 L106 308 L117 308 Z"/>')}
  </svg>`;

  const costas = `<svg class="mm-svg" viewBox="0 0 180 340" role="img" aria-label="Mapa muscular posterior">
    <g class="mm-base" aria-hidden="true">
      <ellipse cx="90" cy="24" rx="14" ry="17"/>
      <rect x="82" y="39" width="16" height="14" rx="4"/>
      <ellipse cx="22" cy="174" rx="6" ry="10"/>
      <ellipse cx="158" cy="174" rx="6" ry="10"/>
      <ellipse cx="70" cy="322" rx="10" ry="6"/>
      <ellipse cx="110" cy="322" rx="10" ry="6"/>
    </g>
    ${regiao(estadoFadiga, 'trap_sup', '<path d="M60 56 L86 44 L94 44 L120 56 L96 63 L84 63 Z"/>')}
    ${regiao(estadoFadiga, 'trap_med', '<path d="M68 63 L112 63 L106 84 L74 84 Z"/>')}
    ${regiao(estadoFadiga, 'trap_inf', '<path d="M76 84 L104 84 L90 120 Z"/>')}
    ${regiao(estadoFadiga, 'romboides', '<path d="M60 66 L73 66 L77 88 L60 88 Z"/><path d="M120 66 L107 66 L103 88 L120 88 Z"/>')}
    ${regiao(estadoFadiga, 'delt_post', '<ellipse cx="48" cy="70" rx="11" ry="11"/><ellipse cx="132" cy="70" rx="11" ry="11"/>')}
    ${regiao(estadoFadiga, 'delt_lat', '<path d="M36 68 Q31 76 35 88 L42 84 L41 72 Z"/><path d="M144 68 Q149 76 145 88 L138 84 L139 72 Z"/>')}
    ${regiao(estadoFadiga, 'latissimo', '<path d="M55 88 L75 90 L88 122 L76 148 L60 140 Q52 114 55 88 Z"/><path d="M125 88 L105 90 L92 122 L104 148 L120 140 Q128 114 125 88 Z"/>')}
    ${regiao(estadoFadiga, 'eretores', '<rect x="78" y="122" width="11" height="36" rx="4"/><rect x="91" y="122" width="11" height="36" rx="4"/>')}
    ${regiao(estadoFadiga, 'triceps_longa', '<path d="M41 90 L50 90 L49 128 L41 128 Z"/><path d="M139 90 L130 90 L131 128 L139 128 Z"/>')}
    ${regiao(estadoFadiga, 'triceps_lat_med', '<path d="M33 90 L41 90 L41 128 L33 122 Z"/><path d="M147 90 L139 90 L139 128 L147 122 Z"/>')}
    ${regiao(estadoFadiga, 'antebraco', '<path d="M30 132 L44 132 L34 166 L22 164 Z"/><path d="M150 132 L136 132 L146 166 L158 164 Z"/>')}
    ${regiao(estadoFadiga, 'gluteo_med', '<path d="M58 158 L72 154 L70 168 L56 172 Z"/><path d="M122 158 L108 154 L110 168 L124 172 Z"/>')}
    ${regiao(estadoFadiga, 'gluteo_max', '<path d="M60 162 Q76 156 89 166 L89 192 Q68 198 56 184 Z"/><path d="M120 162 Q104 156 91 166 L91 192 Q112 198 124 184 Z"/>')}
    ${regiao(estadoFadiga, 'isquiotibiais', '<path d="M58 192 Q74 196 86 196 L82 246 L60 246 Q54 220 58 192 Z"/><path d="M122 192 Q106 196 94 196 L98 246 L120 246 Q126 220 122 192 Z"/>')}
    ${regiao(estadoFadiga, 'pant_gastro', '<path d="M57 254 L79 254 L76 286 Q68 292 60 286 Z"/><path d="M123 254 L101 254 L104 286 Q112 292 120 286 Z"/>')}
    ${regiao(estadoFadiga, 'pant_soleo', '<path d="M60 288 L76 288 L74 314 L63 314 Z"/><path d="M120 288 L104 288 L106 314 L117 314 Z"/>')}
  </svg>`;

  const legenda = `<div class="mm-legenda" aria-label="Legenda de recuperação">
    <span><i class="sw fresco"></i>Recuperado</span>
    <span><i class="sw recuperando"></i>Recuperando</span>
    <span><i class="sw fadigado"></i>Fadigado</span>
    <span><i class="sw baixo"></i>Abaixo da meta</span>
  </div>`;

  if (vista === 'frente') return `<div class="mm-wrap mm-um"><figure class="mm-fig">${frente}<figcaption>Frente</figcaption></figure>${legenda}</div>`;
  if (vista === 'costas') return `<div class="mm-wrap mm-um"><figure class="mm-fig">${costas}<figcaption>Costas</figcaption></figure>${legenda}</div>`;
  return `<div class="mm-wrap"><div class="mm-par"><figure class="mm-fig">${frente}<figcaption>Frente</figcaption></figure><figure class="mm-fig">${costas}<figcaption>Costas</figcaption></figure></div>${legenda}</div>`;
}
