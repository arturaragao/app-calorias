// chart.js — gráfico de linha em SVG, leve, sem biblioteca. Toque/clique mostra data e valor.

import { fmtData, fmtNum, dataDeChave, escapeHtml } from './utils.js';

/** Toque ou arraste o dedo sobre o gráfico: chama `fn` a cada posição (sem travar a rolagem vertical). */
function arrastar(svg, fn) {
  let ativo = false;
  svg.addEventListener('pointerdown', (e) => { ativo = true; fn(e); });
  svg.addEventListener('pointermove', (e) => { if (ativo || e.pointerType === 'mouse') fn(e); });
  const parar = () => { ativo = false; };
  svg.addEventListener('pointerup', parar); svg.addEventListener('pointercancel', parar); svg.addEventListener('pointerleave', parar);
}

/**
 * Barras com marca de meta por barra. barras: [{ rotulo, y, meta?, dica }].
 * Barra acima da meta em mais de 10% fica em âmbar.
 */
export function graficoBarras(el, barras, { unidade = '', cor = '' } = {}) {
  if (!barras.length) { el.innerHTML = '<p class="mudo">Sem registros no período.</p>'; return; }
  const W = 340, H = 170, ml = 36, mr = 8, mt = 10, mb = 22;
  const ymax = Math.max(...barras.map((b) => Math.max(b.y, b.meta || 0))) * 1.1 || 1;
  const bw = (W - ml - mr) / barras.length;
  const py = (v) => mt + (1 - v / ymax) * (H - mt - mb);
  const passo = Math.ceil(barras.length / 6);
  const estiloBar = cor ? ` style="fill:${cor}"` : '';
  el.innerHTML = `<svg class="grafico" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfico de barras">
    ${[0, ymax / 2, ymax / 1.1].map((v) => `<line x1="${ml}" x2="${W - mr}" y1="${py(v)}" y2="${py(v)}" class="grade"/>
      <text x="${ml - 4}" y="${py(v) + 3}" text-anchor="end">${fmtNum(Math.round(v))}</text>`).join('')}
    ${barras.map((b, i) => {
      const w = Math.min(bw * 0.7, 36), x = ml + i * bw + (bw - w) / 2;
      const acima = b.meta && b.y > b.meta * 1.1;
      return `<rect x="${x}" y="${py(b.y)}" width="${w}" height="${py(0) - py(b.y)}" rx="3" class="${acima ? 'barra-acima' : 'barra'}"${acima ? '' : estiloBar} data-i="${i}"/>
        ${b.meta ? `<line x1="${x - 2}" x2="${x + w + 2}" y1="${py(b.meta)}" y2="${py(b.meta)}" class="meta"/>` : ''}
        ${i % passo === 0 ? `<text x="${x + w / 2}" y="${H - 6}" text-anchor="middle">${escapeHtml(b.rotulo)}</text>` : ''}`;
    }).join('')}
  </svg><p class="mudo legenda" id="dica-b">Toque numa barra para ver o valor · traço = meta</p>`;
  const svg = el.querySelector('svg');
  arrastar(svg, (e) => {
    const b = svg.getBoundingClientRect();
    const i = Math.max(0, Math.min(barras.length - 1, Math.floor((((e.clientX - b.left) / b.width) * W - ml) / bw)));
    svg.querySelectorAll('rect[data-i]').forEach((r) => r.classList.toggle('sel', Number(r.dataset.i) === i));
    el.querySelector('#dica-b').textContent = barras[i].dica || `${barras[i].rotulo}: ${fmtNum(Math.round(barras[i].y))} ${unidade}`;
  });
}

/**
 * pontos: [{ data: 'AAAA-MM-DD', y }] em ordem cronológica.
 * opcoes: { unidade, casas = 1, linha2: [y…] (ex.: média móvel, mesmo comprimento), rotulo2 }
 */
export function graficoLinha(el, pontos, { unidade = '', casas = 1, linha2 = null, rotulo2 = '', alvo = null, rotuloAlvo = 'alvo', cor = '', cor2 = '' } = {}) {
  if (pontos.length < 2) {
    el.innerHTML = `<p class="mudo">${pontos.length ? 'Registre mais um valor para ver o gráfico.' : 'Sem registros ainda.'}</p>`;
    return;
  }
  const W = 340, H = 170, ml = 36, mr = 8, mt = 10, mb = 22;
  const xs = pontos.map((p) => dataDeChave(p.data).getTime());
  const todos = [...pontos.map((p) => p.y), ...(linha2 || []), ...(alvo != null ? [alvo] : [])];
  let ymin = Math.min(...todos), ymax = Math.max(...todos);
  if (ymax - ymin < 1e-9) { ymin -= 1; ymax += 1; }
  const pad = (ymax - ymin) * 0.1; ymin -= pad; ymax += pad;
  const x0 = xs[0], x1 = xs.at(-1) === x0 ? x0 + 1 : xs.at(-1);
  const px = (t) => ml + ((t - x0) / (x1 - x0)) * (W - ml - mr);
  const py = (v) => mt + (1 - (v - ymin) / (ymax - ymin)) * (H - mt - mb);
  const caminho = (ys) => ys.map((y, i) => `${i ? 'L' : 'M'}${px(xs[i]).toFixed(1)},${py(y).toFixed(1)}`).join('');
  const area = (ys) => `${caminho(ys)} L${px(xs.at(-1)).toFixed(1)},${(H - mb).toFixed(1)} L${px(xs[0]).toFixed(1)},${(H - mb).toFixed(1)} Z`;
  const r = (v) => fmtNum(Math.round(v * 10 ** casas) / 10 ** casas);
  const corBase = cor || 'var(--acento)';
  const corTend = cor2 || cor || 'var(--acento)';
  const gradId = `lg-${Math.random().toString(36).slice(2, 8)}`;
  const ysBase = linha2 || pontos.map((p) => p.y);
  el.innerHTML = `<svg class="grafico" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfico de ${pontos.length} registros">
    <defs>
      <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${corTend}" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="${corTend}" stop-opacity="0.01"/>
      </linearGradient>
    </defs>
    ${[ymin + pad, (ymin + ymax) / 2, ymax - pad].map((v) => `<line x1="${ml}" x2="${W - mr}" y1="${py(v)}" y2="${py(v)}" class="grade"/>
      <text x="${ml - 4}" y="${py(v) + 3}" text-anchor="end">${r(v)}</text>`).join('')}
    <text x="${ml}" y="${H - 6}">${fmtData(pontos[0].data).slice(0, 5)}</text>
    <text x="${W - mr}" y="${H - 6}" text-anchor="end">${fmtData(pontos.at(-1).data).slice(0, 5)}</text>
    ${alvo != null ? `<line x1="${ml}" x2="${W - mr}" y1="${py(alvo)}" y2="${py(alvo)}" class="alvo"/>
      <text x="${W - mr - 2}" y="${py(alvo) - 4}" text-anchor="end" class="alvo-t">${escapeHtml(rotuloAlvo)} ${r(alvo)}</text>` : ''}
    <path d="${area(ysBase)}" fill="url(#${gradId})"/>
    ${linha2 ? `<path d="${caminho(linha2)}" class="l2" style="stroke:${corTend};stroke-width:2.6;stroke-dasharray:none;fill:none;opacity:.98"/>` : ''}
    <path d="${caminho(pontos.map((p) => p.y))}" class="l1" style="stroke:${linha2 ? 'var(--txt2)' : corBase};${linha2 ? 'stroke-width:1.4;opacity:.62;' : 'stroke-width:2.4;'}"/>
    ${pontos.map((p, i) => `<circle cx="${px(xs[i])}" cy="${py(p.y)}" r="${pontos.length > 40 ? 2 : 3.2}" class="pt" style="fill:${linha2 ? 'var(--txt2)' : corBase};stroke:none;${linha2 ? 'opacity:.78;' : ''}"/>`).join('')}
    <line class="cursor" y1="${mt}" y2="${H - mb}" visibility="hidden"/>
    <g class="dica" hidden><rect rx="6" height="22"/><text></text></g>
  </svg>${linha2 ? `<p class="mudo legenda"><span class="sw1" style="background:var(--txt2);border-color:var(--txt2)"></span> balança <span class="sw2" style="background:${corTend};border-color:${corTend};border-top-style:solid"></span> ${escapeHtml(rotulo2)}</p>` : ''}`;
  const svg = el.querySelector('svg'), dica = svg.querySelector('.dica'), cursor = svg.querySelector('.cursor');
  arrastar(svg, (e) => {
    const b = svg.getBoundingClientRect();
    const x = ((e.clientX - b.left) / b.width) * W;
    let i = 0;
    xs.forEach((t, j) => { if (Math.abs(px(t) - x) < Math.abs(px(xs[i]) - x)) i = j; });
    const txt = `${fmtData(pontos[i].data).slice(0, 5)}: ${r(pontos[i].y)} ${unidade}${linha2 ? ` · ${rotulo2.split(' ')[0]} ${r(linha2[i])}` : ''}`;
    cursor.setAttribute('x1', px(xs[i])); cursor.setAttribute('x2', px(xs[i])); cursor.setAttribute('visibility', 'visible');
    const tx = dica.querySelector('text'), rect = dica.querySelector('rect');
    tx.textContent = txt;
    const w = txt.length * 6.2 + 12;
    const cx = Math.min(Math.max(px(xs[i]) - w / 2, 2), W - w - 2);
    const cy = Math.max(py(pontos[i].y) - 30, 2);
    rect.setAttribute('x', cx); rect.setAttribute('y', cy); rect.setAttribute('width', w);
    tx.setAttribute('x', cx + 6); tx.setAttribute('y', cy + 15);
    dica.hidden = false;
  });
}

/**
 * Barras empilhadas (ex.: massa magra + massa gorda). barras: [{ rotulo, a, b, dica }].
 * `a` embaixo (cor de acento), `b` em cima.
 */
export function graficoEmpilhado(el, barras, { rotuloA = '', rotuloB = '', unidade = '' } = {}) {
  if (!barras.length) { el.innerHTML = '<p class="mudo">Sem avaliações com % de gordura no período.</p>'; return; }
  const W = 340, H = 170, ml = 36, mr = 8, mt = 10, mb = 22;
  const ymax = Math.max(...barras.map((b) => b.a + b.b)) * 1.1 || 1;
  const bw = (W - ml - mr) / barras.length;
  const py = (v) => mt + (1 - v / ymax) * (H - mt - mb);
  const passo = Math.ceil(barras.length / 6);
  el.innerHTML = `<svg class="grafico" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfico de barras empilhadas">
    ${[0, ymax / 2, ymax / 1.1].map((v) => `<line x1="${ml}" x2="${W - mr}" y1="${py(v)}" y2="${py(v)}" class="grade"/>
      <text x="${ml - 4}" y="${py(v) + 3}" text-anchor="end">${fmtNum(Math.round(v))}</text>`).join('')}
    ${barras.map((b, i) => {
      const w = Math.min(bw * 0.6, 34), x = ml + i * bw + (bw - w) / 2;
      return `<rect x="${x}" y="${py(b.a)}" width="${w}" height="${py(0) - py(b.a)}" class="barra" data-i="${i}"/>
        <rect x="${x}" y="${py(b.a + b.b)}" width="${w}" height="${py(0) - py(b.b)}" rx="2" class="barra-b" data-i="${i}"/>
        ${i % passo === 0 ? `<text x="${x + w / 2}" y="${H - 6}" text-anchor="middle">${escapeHtml(b.rotulo)}</text>` : ''}`;
    }).join('')}
  </svg><p class="mudo legenda"><span class="sq a"></span> ${escapeHtml(rotuloA)} <span class="sq b"></span> ${escapeHtml(rotuloB)}</p>
  <p class="mudo legenda" id="dica-e">Toque numa barra para ver os valores</p>`;
  const svg = el.querySelector('svg');
  arrastar(svg, (e) => {
    const r = svg.getBoundingClientRect();
    const i = Math.max(0, Math.min(barras.length - 1, Math.floor((((e.clientX - r.left) / r.width) * W - ml) / bw)));
    svg.querySelectorAll('rect[data-i]').forEach((x) => x.classList.toggle('sel', Number(x.dataset.i) === i));
    el.querySelector('#dica-e').textContent = barras[i].dica || `${barras[i].rotulo}: ${fmtNum(barras[i].a)} + ${fmtNum(barras[i].b)} ${unidade}`;
  });
}

/** Mini-gráfico (sparkline) para cartões de mudanças em 3/7/14 dias. */
export function sparklineSvg(valores, cor = '#a78bfa', { largura = 72, altura = 28 } = {}) {
  const validos = (valores || []).filter((v) => v != null && Number.isFinite(v));
  if (validos.length < 2) return `<svg class="mf-spark" viewBox="0 0 ${largura} ${altura}" aria-hidden="true"><line x1="4" y1="${altura / 2}" x2="${largura - 4}" y2="${altura / 2}" stroke="${cor}" stroke-opacity="0.3" stroke-width="1.5" stroke-dasharray="2 3"/></svg>`;
  const min = Math.min(...validos), max = Math.max(...validos);
  const sp = Math.max(0.01, max - min);
  const pts = validos.map((v, i) => [4 + (i / (validos.length - 1)) * (largura - 8), 4 + (1 - (v - min) / sp) * (altura - 8)]);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const [lx, ly] = pts.at(-1);
  return `<svg class="mf-spark" viewBox="0 0 ${largura} ${altura}" aria-hidden="true">
    <path d="${d}" fill="none" stroke="${cor}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="2.6" fill="${cor}"/>
  </svg>`;
}

/** Helper de scrubbing com dedo e mouse (pointer capture, sem travar rolagem vertical). */
function ligarScrub(wrap, svg, W, xs, onIdx) {
  let ativo = false;
  const pick = (clientX) => {
    const r = svg.getBoundingClientRect();
    if (!r.width || !xs.length) return;
    const x = ((clientX - r.left) / r.width) * W;
    let best = 0, dist = Infinity;
    for (let i = 0; i < xs.length; i++) {
      const d = Math.abs(xs[i] - x);
      if (d < dist) { dist = d; best = i; }
    }
    onIdx(best);
  };
  wrap.addEventListener('pointerdown', (e) => {
    ativo = true;
    try { wrap.setPointerCapture(e.pointerId); } catch {}
    pick(e.clientX);
  });
  wrap.addEventListener('pointermove', (e) => { if (ativo) pick(e.clientX); });
  const fim = () => { ativo = false; };
  wrap.addEventListener('pointerup', fim);
  wrap.addEventListener('pointercancel', fim);
  wrap.addEventListener('dblclick', () => onIdx(null));
}

/**
 * Gráfico de tendência de peso estilo MacroFactor:
 * pontos: [{ data, tend, real, kg? }] (dias sem pesagem têm real: false e só entram na linha de tendência).
 */
export function graficoTendenciaMacro(el, pontos, { unidade = 'kg', casas = 1, alvo = null, cor = '#a78bfa', aoInspecionar = null } = {}) {
  if (!el) return;
  if (!pontos || pontos.length < 2) {
    el.innerHTML = `<p class="mudo" style="margin:12px 0">${pontos?.length ? 'Registre mais uma pesagem para ver a tendência.' : 'Sem pesagens no período.'}</p>`;
    return;
  }
  const W = 360, H = 204, PL = 6, PR = 42, PT = 14, PB = 24;
  const pw = W - PL - PR, ph = H - PT - PB;
  const vals = pontos.flatMap((p) => (p.real && p.kg != null ? [p.tend, p.kg] : [p.tend]));
  if (alvo != null) vals.push(alvo);
  let minV = Math.min(...vals), maxV = Math.max(...vals);
  if (maxV - minV < 0.3) { minV -= 0.4; maxV += 0.4; }
  const pad = (maxV - minV) * 0.1;
  minV -= pad; maxV += pad;
  const span = Math.max(0.2, maxV - minV);
  const xOf = (i) => PL + (i / (pontos.length - 1)) * pw;
  const yOf = (v) => PT + (1 - (v - minV) / span) * ph;
  const xs = pontos.map((_, i) => xOf(i));
  const ysT = pontos.map((p) => yOf(p.tend));
  const f = (v) => fmtNum(Math.round(v * 10 ** casas) / 10 ** casas);
  const gradId = `tm-${Math.random().toString(36).slice(2, 8)}`;
  const pathOf = (arr) => arr.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const trendPts = pontos.map((_, i) => [xs[i], ysT[i]]);
  const areaD = `${pathOf(trendPts)} L${xs.at(-1).toFixed(1)},${(PT + ph).toFixed(1)} L${xs[0].toFixed(1)},${(PT + ph).toFixed(1)} Z`;
  const reaisPts = pontos.map((p, i) => (p.real && p.kg != null ? { x: xs[i], y: yOf(p.kg), i } : null)).filter(Boolean);
  const passoX = Math.max(1, Math.floor((pontos.length - 1) / 3));

  el.innerHTML = `<div class="mf-chart-wrap"><svg class="grafico mf-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Tendência de peso e pontos da balança">
    <defs><linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${cor}" stop-opacity="0.24"/>
      <stop offset="100%" stop-color="${cor}" stop-opacity="0.01"/>
    </linearGradient></defs>
    ${[0, 1, 2, 3].map((t) => {
      const v = minV + (span * t) / 3, y = yOf(v);
      return `<line x1="${PL}" y1="${y.toFixed(1)}" x2="${W - PR}" y2="${y.toFixed(1)}" class="grade"/>
        <text x="${W - PR + 6}" y="${(y + 3.5).toFixed(1)}" class="mf-axis">${f(v)}</text>`;
    }).join('')}
    ${pontos.map((p, i) => (i % passoX === 0 || i === pontos.length - 1 && i - Math.floor(i / passoX) * passoX > passoX * 0.4)
      ? `<text x="${xs[i].toFixed(1)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === pontos.length - 1 ? 'end' : 'middle'}" class="mf-axis">${fmtData(p.data).slice(0, 5)}</text>` : '').join('')}
    ${alvo != null ? `<line x1="${PL}" y1="${yOf(alvo).toFixed(1)}" x2="${W - PR}" y2="${yOf(alvo).toFixed(1)}" class="alvo" style="stroke:${cor};stroke-opacity:.7"/>
      <text x="${W - PR - 4}" y="${(yOf(alvo) - 4).toFixed(1)}" text-anchor="end" class="mf-axis" style="fill:${cor}">alvo ${f(alvo)}</text>` : ''}
    <path d="${areaD}" fill="url(#${gradId})"/>
    ${reaisPts.length > 1 ? `<path d="${pathOf(reaisPts.map((p) => [p.x, p.y]))}" fill="none" class="mf-line-raw"/>` : ''}
    <path d="${pathOf(trendPts)}" fill="none" stroke="${cor}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
    ${pontos.length <= 120 ? reaisPts.map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${pontos.length <= 35 ? 2.9 : 2.1}" class="mf-dot-raw"/>`).join('') : ''}
    <line class="mf-cursor" y1="${PT}" y2="${PT + ph}" hidden/>
    <circle class="mf-pt-raw" r="4.2" hidden/>
    <circle class="mf-pt-tend" r="5" fill="${cor}" hidden/>
  </svg></div>`;

  const wrap = el.querySelector('.mf-chart-wrap');
  const svg = el.querySelector('svg');
  const cur = svg.querySelector('.mf-cursor');
  const ptT = svg.querySelector('.mf-pt-tend');
  const ptR = svg.querySelector('.mf-pt-raw');

  ligarScrub(wrap, svg, W, xs, (idx) => {
    if (idx == null || !pontos[idx]) {
      cur.setAttribute('hidden', ''); ptT.setAttribute('hidden', ''); ptR.setAttribute('hidden', '');
      aoInspecionar?.(null);
      return;
    }
    const p = pontos[idx], cx = xs[idx], cy = ysT[idx];
    cur.setAttribute('x1', cx.toFixed(1)); cur.setAttribute('x2', cx.toFixed(1)); cur.removeAttribute('hidden');
    ptT.setAttribute('cx', cx.toFixed(1)); ptT.setAttribute('cy', cy.toFixed(1)); ptT.removeAttribute('hidden');
    if (p.real && p.kg != null) {
      ptR.setAttribute('cx', cx.toFixed(1)); ptR.setAttribute('cy', yOf(p.kg).toFixed(1)); ptR.removeAttribute('hidden');
    } else ptR.setAttribute('hidden', '');
    aoInspecionar?.(p, { f, unidade });
  });
}

/**
 * Gráfico de gasto estimado (TDEE) com faixa sombreada de variação/confiança.
 * pontos: [{ data, y, low, high, spread }].
 */
export function graficoGastoMacro(el, pontos, { cor = '#e8956a', aoInspecionar = null } = {}) {
  if (!el) return;
  if (!pontos || pontos.length < 2) {
    el.innerHTML = `<p class="mudo" style="margin:12px 0">Com mais dias de registros, o gráfico com faixa de variação aparece aqui.</p>`;
    return;
  }
  const W = 360, H = 204, PL = 6, PR = 48, PT = 14, PB = 24;
  const pw = W - PL - PR, ph = H - PT - PB;
  const minV = Math.floor((Math.min(...pontos.map((p) => p.low)) - 40) / 50) * 50;
  const maxV = Math.ceil((Math.max(...pontos.map((p) => p.high)) + 40) / 50) * 50;
  const span = Math.max(100, maxV - minV);
  const xOf = (i) => PL + (i / (pontos.length - 1)) * pw;
  const yOf = (v) => PT + (1 - (v - minV) / span) * ph;
  const xs = pontos.map((_, i) => xOf(i));
  const ys = pontos.map((p) => yOf(p.y));
  const pathOf = (arr) => arr.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const topPts = pontos.map((p, i) => [xs[i], yOf(p.high)]);
  const botPts = pontos.map((p, i) => [xs[i], yOf(p.low)]).reverse();
  const bandD = `${pathOf(topPts)} ${botPts.map((p) => `L${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')} Z`;
  const passoX = Math.max(1, Math.floor((pontos.length - 1) / 3));

  el.innerHTML = `<div class="mf-chart-wrap"><svg class="grafico mf-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gasto energético estimado com faixa de variação">
    ${[0, 1, 2, 3].map((t) => {
      const v = minV + (span * t) / 3, y = yOf(v);
      return `<line x1="${PL}" y1="${y.toFixed(1)}" x2="${W - PR}" y2="${y.toFixed(1)}" class="grade"/>
        <text x="${W - PR + 6}" y="${(y + 3.5).toFixed(1)}" class="mf-axis">${fmtNum(Math.round(v))}</text>`;
    }).join('')}
    ${pontos.map((p, i) => (i % passoX === 0 || i === pontos.length - 1 && i - Math.floor(i / passoX) * passoX > passoX * 0.4)
      ? `<text x="${xs[i].toFixed(1)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === pontos.length - 1 ? 'end' : 'middle'}" class="mf-axis">${fmtData(p.data).slice(0, 5)}</text>` : '').join('')}
    <path d="${bandD}" fill="${cor}" fill-opacity="0.2" stroke="${cor}" stroke-opacity="0.38" stroke-width="0.9"/>
    <path d="${pathOf(pontos.map((_, i) => [xs[i], ys[i]]))}" fill="none" stroke="${cor}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
    <line class="mf-cursor" y1="${PT}" y2="${PT + ph}" hidden/>
    <line class="mf-band-seg" stroke="${cor}" stroke-width="2.2" stroke-opacity="0.85" hidden/>
    <circle class="mf-pt-tend" r="5" fill="${cor}" hidden/>
  </svg></div>`;

  const wrap = el.querySelector('.mf-chart-wrap');
  const svg = el.querySelector('svg');
  const cur = svg.querySelector('.mf-cursor');
  const seg = svg.querySelector('.mf-band-seg');
  const pt = svg.querySelector('.mf-pt-tend');

  ligarScrub(wrap, svg, W, xs, (idx) => {
    if (idx == null || !pontos[idx]) {
      cur.setAttribute('hidden', ''); seg.setAttribute('hidden', ''); pt.setAttribute('hidden', '');
      aoInspecionar?.(null);
      return;
    }
    const p = pontos[idx], cx = xs[idx], cy = ys[idx];
    cur.setAttribute('x1', cx.toFixed(1)); cur.setAttribute('x2', cx.toFixed(1)); cur.removeAttribute('hidden');
    seg.setAttribute('x1', cx.toFixed(1)); seg.setAttribute('x2', cx.toFixed(1));
    seg.setAttribute('y1', yOf(p.low).toFixed(1)); seg.setAttribute('y2', yOf(p.high).toFixed(1)); seg.removeAttribute('hidden');
    pt.setAttribute('cx', cx.toFixed(1)); pt.setAttribute('cy', cy.toFixed(1)); pt.removeAttribute('hidden');
    aoInspecionar?.(p);
  });
}
