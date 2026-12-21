// views/corpo.js — hub unificado Corpo com sub-abas underline (Evolução · Registros · Fotos & IA · Exames).

import { db } from '../db.js';
import { estado } from '../state.js';
import { ic } from '../icones.js';
import { comprimir } from '../photos.js';
import { ligarBotaoCamera } from './camera.js';
import { motorIA, lerLaudoExameFoto } from '../ia.js';
import {
  ANALITOS_EXAMES, ANALITO_POR_ID, referenciaPadraoAnalito,
  normalizarRegistroExame, ultimosValoresExames, serieAnalitoExames, alertasExames,
} from '../nutri-plus.js';
import { chaveData, fmtData, fmtNum } from '../utils.js';
import { topo, esc, $, $$, aviso, abrirFolha, fecharFolha, confirmar } from '../ui.js';
import { ordemDe, salvarOrdem, primeiraDaOrdem, BLOCOS } from '../layout.js';
import { ligarArrastar } from '../arrastar.js';

const ABAS_MAPA = Object.fromEntries(BLOCOS.corpoAbas);
const abasOrdenadas = () => ordemDe('corpoAbas').map((id) => [id, ABAS_MAPA[id] || id]);

const HANDLERS = ['onclick', 'oninput', 'onchange', 'onkeydown', 'onsubmit',
  'onpointerdown', 'onpointermove', 'onpointerup', 'onpointercancel', 'oncontextmenu'];

function limpar(el) {
  el._desligarArrastar?.();
  for (const h of HANDLERS) el[h] = null;
}

export async function render(tela) {
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  const abaQ = qs.get('aba');
  const abas = abasOrdenadas();
  const ids = abas.map(([id]) => id);
  if (abaQ && ids.includes(abaQ)) estado.abaCorpo = abaQ;
  if (!estado.abaCorpo || !ids.includes(estado.abaCorpo)) {
    estado.abaCorpo = primeiraDaOrdem(BLOCOS.corpoAbas.map(([id]) => id), estado.config?.layout?.corpoAbas?.ordem, estado.config?.layout?.corpoAbas?.ocultos) || 'evolucao';
  }

  topo('<h1 class="esq">Corpo</h1>');
  tela.innerHTML = `<div class="subtabs" role="tablist" aria-label="Seções de Corpo">
      ${abas.map(([id, rot]) => `<button type="button" role="tab" data-corpo-aba="${id}" aria-selected="${id === estado.abaCorpo}">${rot}</button>`).join('')}
    </div>
    <div id="corpo-conteudo"></div>`;
  const tablist = tela.querySelector('[role=tablist]');
  ligarArrastar(tablist, {
    seletor: '[data-corpo-aba]',
    apenasFilhos: true,
    idDe: (el) => el.dataset.corpoAba,
    ignorarBotoesInternos: false,
    eixo: 'x',
    atrasoMs: 400,
    aoReordenar: (novaOrdem) => {
      salvarOrdem('corpoAbas', novaOrdem);
      aviso('Ordem das abas salva');
    },
  });

  let req = 0;
  const abrir = async () => {
    const minha = ++req;
    const id = estado.abaCorpo;
    $$('[data-corpo-aba]', tela).forEach((b) => b.setAttribute('aria-selected', b.dataset.corpoAba === id));
    const box = $('#corpo-conteudo', tela);
    limpar(box);
    const palco = document.createElement('div');
    try {
      if (id === 'evolucao') {
        const m = await import('./progresso.js');
        if (minha !== req) return;
        await m.render(palco, { semTopo: true });
      } else if (id === 'registros') {
        const m = await import('./registros.js');
        if (minha !== req) return;
        await m.render(palco, { semTopo: true });
      } else if (id === 'exames') {
        await renderExames(palco);
      } else {
        const m = await import('./reg-fotos.js');
        if (minha !== req) return;
        await m.render(palco);
      }
      if (minha !== req) return;
      box.replaceChildren(palco);
    } catch (e) {
      if (minha !== req) return;
      console.error(e);
      box.innerHTML = `<div class="card"><p>Erro ao abrir esta seção.</p><p class="mudo">${esc(String(e.message || e))}</p></div>`;
    }
  };

  tela.querySelector('[role=tablist]').onclick = (e) => {
    const b = e.target.closest('[data-corpo-aba]');
    if (!b || b.dataset.corpoAba === estado.abaCorpo) return;
    estado.abaCorpo = b.dataset.corpoAba;
    abrir();
  };

  await abrir();
}

// ---------- Corpo › Exames (kv 'exames') ----------

async function lerExames() {
  const arr = await db.get('kv', 'exames').catch(() => []);
  return Array.isArray(arr) ? arr.filter((r) => r && r.id && r.data && r.valores) : [];
}

async function salvarExames(lista) {
  const ord = [...lista].sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : (b.criadoEm || 0) - (a.criadoEm || 0)));
  await db.put('kv', 'exames', ord);
  return ord;
}

const fmtRef = (min, max) => {
  if (min != null && max != null) return `${fmtNum(min)}–${fmtNum(max)}`;
  if (max != null) return `≤ ${fmtNum(max)}`;
  if (min != null) return `≥ ${fmtNum(min)}`;
  return 'sem ref.';
};

const rotStatus = (s) => (s === 'alto' ? 'Alto' : s === 'baixo' ? 'Baixo' : s === 'normal' ? 'Normal' : '—');

function graficoExameSvg(serie) {
  const pts = serie?.pontos || [];
  if (!pts.length) return '<p class="mudo" style="margin:6px 0 0">Sem histórico para este analito.</p>';
  const w = 320, h = 132, px = 34, py = 18;
  const vals = pts.map((p) => p.valor);
  const ult = pts.at(-1);
  const minRef = ult.refMin;
  const maxRef = ult.refMax;
  let yMin = Math.min(...vals, ...(minRef != null ? [minRef] : []), ...(maxRef != null ? [maxRef * 0.6] : []));
  let yMax = Math.max(...vals, ...(maxRef != null ? [maxRef] : []), ...(minRef != null ? [minRef * 1.4] : []));
  if (!(yMax > yMin)) { yMin -= 1; yMax += 1; }
  const padY = (yMax - yMin) * 0.14;
  yMin = Math.max(0, yMin - padY);
  yMax += padY;
  const xAt = (i) => (pts.length === 1 ? w / 2 : px + (i / (pts.length - 1)) * (w - px * 2));
  const yAt = (v) => py + ((yMax - v) / (yMax - yMin)) * (h - py * 2);

  let banda = '';
  if (minRef != null || maxRef != null) {
    const topoB = maxRef != null ? yAt(Math.min(yMax, maxRef)) : py;
    const baseB = minRef != null ? yAt(Math.max(yMin, minRef)) : h - py;
    if (baseB > topoB) {
      banda = `<rect x="${px}" y="${topoB.toFixed(1)}" width="${w - px * 2}" height="${(baseB - topoB).toFixed(1)}" fill="var(--ok)" opacity="0.14" rx="4"/>`;
    }
  }
  const poly = pts.length > 1 ? `<polyline fill="none" stroke="var(--acento)" stroke-width="2.2" points="${pts.map((p, i) => `${xAt(i).toFixed(1)},${yAt(p.valor).toFixed(1)}`).join(' ')}"/>` : '';
  const circles = pts.map((p, i) => {
    const cor = p.status === 'normal' ? 'var(--ok)' : p.status === 'sem_ref' ? 'var(--acento)' : 'var(--alerta)';
    return `<circle cx="${xAt(i).toFixed(1)}" cy="${yAt(p.valor).toFixed(1)}" r="4.5" fill="${cor}" stroke="var(--sup)" stroke-width="1.5"><title>${fmtData(p.data)}: ${fmtNum(p.valor)} ${esc(p.unidade)}</title></circle>`;
  }).join('');
  const lblMin = yMin.toLocaleString('pt-BR', { maximumFractionDigits: yMax < 10 ? 1 : 0 });
  const lblMax = yMax.toLocaleString('pt-BR', { maximumFractionDigits: yMax < 10 ? 1 : 0 });
  return `<svg viewBox="0 0 ${w} ${h}" class="ex-svg" role="img" aria-label="Histórico de ${esc(serie.def?.nome || '')}">
    ${banda}
    <line x1="${px}" y1="${py}" x2="${w - px}" y2="${py}" stroke="var(--borda)" stroke-width="1"/>
    <line x1="${px}" y1="${h - py}" x2="${w - px}" y2="${h - py}" stroke="var(--borda)" stroke-width="1"/>
    ${poly}${circles}
    <text x="${px - 4}" y="${py + 4}" text-anchor="end" font-size="10" fill="var(--txt2)">${lblMax}</text>
    <text x="${px - 4}" y="${h - py + 3}" text-anchor="end" font-size="10" fill="var(--txt2)">${lblMin}</text>
    <text x="${xAt(0).toFixed(1)}" y="${h - 4}" text-anchor="${pts.length === 1 ? 'middle' : 'start'}" font-size="10" fill="var(--txt2)">${fmtData(pts[0].data)}</text>
    ${pts.length > 1 ? `<text x="${xAt(pts.length - 1).toFixed(1)}" y="${h - 4}" text-anchor="end" font-size="10" fill="var(--txt2)">${fmtData(pts.at(-1).data)}</text>` : ''}
  </svg>`;
}

async function renderExames(el) {
  let registros = await lerExames();
  let analitoGraf = 'ldl';
  const sexo = estado.perfil?.sexo || 'M';

  const pintar = () => {
    const ultimos = ultimosValoresExames(registros, sexo);
    const alertas = alertasExames(registros, sexo);
    const listaUlt = Object.values(ultimos);
    if (listaUlt.length && !ultimos[analitoGraf]) analitoGraf = listaUlt[0].id;
    const serie = serieAnalitoExames(registros, analitoGraf, sexo);

    el.innerHTML = `<div class="nt-wrap">
      <div class="nt-hero">
        <div class="nt-hero-top">
          <b class="num">${registros.length} ${registros.length === 1 ? 'coleta' : 'coletas'}</b>
          <span>${listaUlt.length} de ${ANALITOS_EXAMES.length} analitos</span>
        </div>
        <div class="nt-acoes-linha">
          <button type="button" class="tr-btn-largo forte" data-ex-novo>${ic('plus', 'p')} Registrar exame</button>
          <button type="button" class="tr-btn-largo" data-ex-foto>${ic('camera', 'p')} Ler laudo por foto</button>
        </div>
        <small class="mudo" style="margin-top:-2px">Os últimos valores entram automaticamente no dossiê da IA e na aba Saúde. Faixas de referência são editáveis (variam por laboratório).</small>
      </div>

      ${alertas.length ? `<section class="nt-dicas nt-ex-alerta">
        <b>Pontos de atenção nos últimos exames</b>
        ${alertas.slice(0, 4).map((a) => `<p>• <b>${esc(a.titulo)}</b> (${fmtNum(a.valor)} ${esc(a.unidade)}): ${esc(a.acao)}</p>`).join('')}
      </section>` : ''}

      ${listaUlt.length ? `
        <div class="tr-sec-h"><h2>Evolução por analito</h2></div>
        <div class="card ex-chart-card">
          <label class="campo" style="margin-bottom:8px"><span>Analito</span>
            <select id="ex-graf-sel">${listaUlt.map((u) => `<option value="${esc(u.id)}" ${u.id === analitoGraf ? 'selected' : ''}>${esc(u.nome)} (${fmtNum(u.valor)} ${esc(u.unidade)})</option>`).join('')}</select>
          </label>
          ${graficoExameSvg(serie)}
          ${serie.pontos.length ? `<p class="mudo num" style="margin:6px 0 0;font-size:var(--fs-13)">Faixa sombreada: ${fmtRef(serie.pontos.at(-1).refMin, serie.pontos.at(-1).refMax)} ${esc(serie.pontos.at(-1).unidade)}</p>` : ''}
        </div>

        <div class="tr-sec-h"><h2>Últimos resultados</h2><span class="mudo">${listaUlt.length}</span></div>
        <div class="tr-grupo">${listaUlt.map((u) => `<div class="tr-cel sem-ic" data-ex-ver="${esc(u.id)}" role="button" tabindex="0">
          <div class="tr-cel-txt">
            <b>${esc(u.nome)}</b>
            <small>${fmtData(u.data)} · Ref.: ${fmtRef(u.refMin, u.refMax)} ${esc(u.unidade)}</small>
          </div>
          <div class="ex-val-col">
            <span class="num" style="font-weight:600">${fmtNum(u.valor)} <small class="mudo">${esc(u.unidade)}</small></span>
            <span class="nt-status ex-st ${u.status}">${rotStatus(u.status)}</span>
          </div>
        </div>`).join('')}</div>
      ` : `<div class="tr-grupo"><div class="tr-vazio">Nenhum exame registrado ainda. Adicione manualmente ou envie foto de um laudo para revisar antes de salvar.</div></div>`}

      ${registros.length ? `<div class="tr-sec-h"><h2>Histórico de coletas</h2><span class="mudo">${registros.length}</span></div>
        <div class="tr-grupo">${registros.map((r) => {
          const n = Object.keys(r.valores || {}).length;
          return `<div class="tr-cel sem-ic">
            <div class="tr-cel-txt">
              <b>${fmtData(r.data)}</b>
              <small>${n} ${n === 1 ? 'analito' : 'analitos'}${r.obs ? ` · ${esc(r.obs.slice(0, 48))}` : ''}</small>
            </div>
            <div style="display:flex;gap:6px;flex:none">
              <button type="button" class="tr-cel-acao" data-ex-edit="${esc(r.id)}">Editar</button>
              <button type="button" class="ico" data-ex-del="${esc(r.id)}" aria-label="Excluir coleta de ${fmtData(r.data)}">${ic('trash-2', 'p')}</button>
            </div>
          </div>`;
        }).join('')}</div>` : ''}
    </div>`;

    const sel = el.querySelector('#ex-graf-sel');
    if (sel) sel.onchange = (e) => { analitoGraf = e.target.value; pintar(); };
  };

  const abrirEditorExame = (inicial = null, origemFoto = false) => {
    const dataIni = inicial?.data || chaveData();
    const obsIni = inicial?.obs || '';
    const valsIni = inicial?.valores || {};
    const grupos = new Map();
    for (const def of ANALITOS_EXAMES) {
      if (!grupos.has(def.grupo)) grupos.set(def.grupo, []);
      grupos.get(def.grupo).push(def);
    }
    const p = abrirFolha(
      origemFoto ? 'Conferir laudo antes de salvar' : (inicial?.id ? 'Editar exame' : 'Registrar exame'),
      `<form id="form-ex" novalidate class="ex-form">
        ${origemFoto ? '<p class="nota" style="margin:0 0 10px">Confira todos os valores, unidades e faixas extraídas pela IA antes de salvar.</p>' : ''}
        <div class="tr-grid-2">
          <label class="campo"><span>Data da coleta</span><input type="date" name="data" value="${esc(dataIni)}" required></label>
          <label class="campo"><span>Observação (opcional)</span><input type="text" name="obs" maxlength="200" value="${esc(obsIni)}" placeholder="Ex.: jejum 12 h"></label>
        </div>
        ${[...grupos.entries()].map(([g, defs]) => `
          <p class="secao" style="margin:10px 0 4px">${esc(g)}</p>
          <div class="ex-grid">${defs.map((def) => {
            const pad = referenciaPadraoAnalito(def, sexo);
            const cur = valsIni[def.id] || {};
            const un = cur.unidade || pad.unidade;
            const rMin = cur.refMin !== undefined ? cur.refMin : pad.refMin;
            const rMax = cur.refMax !== undefined ? cur.refMax : pad.refMax;
            return `<div class="ex-row">
              <div class="ex-row-top">
                <label class="campo" style="margin:0;flex:1"><span>${esc(def.nome)}</span>
                  <input type="text" inputmode="decimal" data-ex-v="${def.id}" value="${cur.valor != null ? fmtNum(cur.valor) : ''}" placeholder="—"></label>
                <label class="campo ex-un" style="margin:0"><span>Un.</span>
                  <input type="text" maxlength="20" data-ex-u="${def.id}" value="${esc(un)}"></label>
              </div>
              <div class="ex-row-ref">
                <label>Mín <input type="text" inputmode="decimal" data-ex-min="${def.id}" value="${rMin != null ? fmtNum(rMin) : ''}" placeholder="—"></label>
                <label>Máx <input type="text" inputmode="decimal" data-ex-max="${def.id}" value="${rMax != null ? fmtNum(rMax) : ''}" placeholder="—"></label>
              </div>
            </div>`;
          }).join('')}</div>
        `).join('')}
        <p class="erro" id="ex-erro"></p>
        <button type="submit" class="btn prim bloco">Salvar exame</button>
      </form>`,
      { foco: false },
    );
    $('#form-ex', p).onsubmit = async (ev) => {
      ev.preventDefault();
      const f = ev.target;
      const valores = {};
      for (const def of ANALITOS_EXAMES) {
        const vRaw = f.querySelector(`[data-ex-v="${def.id}"]`).value.trim();
        if (!vRaw) continue;
        const uRaw = f.querySelector(`[data-ex-u="${def.id}"]`).value.trim();
        const minRaw = f.querySelector(`[data-ex-min="${def.id}"]`).value.trim();
        const maxRaw = f.querySelector(`[data-ex-max="${def.id}"]`).value.trim();
        valores[def.id] = {
          valor: vRaw,
          unidade: uRaw,
          refMin: minRaw === '' ? null : minRaw,
          refMax: maxRaw === '' ? null : maxRaw,
        };
      }
      const res = normalizarRegistroExame({
        id: inicial?.id,
        criadoEm: inicial?.criadoEm,
        data: f.data.value,
        obs: f.obs.value,
        valores,
      }, sexo);
      if (!res.ok) {
        $('#ex-erro', p).textContent = res.erro;
        return;
      }
      const sem = registros.filter((x) => x.id !== res.registro.id);
      registros = await salvarExames([res.registro, ...sem]);
      fecharFolha();
      aviso('Exame salvo.');
      pintar();
    };
  };

  const abrirLeituraFoto = async () => {
    if (!(await motorIA({ comImagem: true }))) {
      return aviso('Configure sua chave Gemini ou Ponte Privada em Configurações › IA.');
    }
    const ok = await confirmar(
      'A foto do laudo será enviada à IA configurada (Ponte Privada preferencial ou Gemini) apenas para extrair os números. Nada é salvo sem sua conferência. Deseja continuar?',
      { titulo: 'Privacidade do laudo', ok: 'Continuar', cancelar: 'Cancelar' },
    );
    if (!ok) return;
    const p = abrirFolha('Ler laudo por foto', `
      <p class="mudo" style="margin-top:0">Envie de 1 a 3 fotos nítidas do laudo. A IA vai preencher os campos para você revisar antes de salvar.</p>
      <div class="grade2">
        <label class="btn prim">${ic('camera', 'p')} Câmera<input type="file" accept="image/*" capture="environment" hidden></label>
        <label class="btn">${ic('upload', 'p')} Galeria (até 3)<input type="file" accept="image/*" multiple hidden></label>
      </div>
      <div id="ex-foto-st" class="mudo" style="margin-top:10px"></div>`, { foco: false });
    const lerArqs = async (arqs) => {
      if (!arqs.length) return;
      $('#ex-foto-st', p).textContent = 'Extraindo valores do laudo…';
      try {
        const blobs = await Promise.all(arqs.map((a) => comprimir(a)));
        const ext = await lerLaudoExameFoto(blobs);
        fecharFolha();
        if (!Object.keys(ext.valores || {}).length) {
          return aviso(ext.obs || 'Não encontrei valores legíveis na foto.');
        }
        setTimeout(() => abrirEditorExame(ext, true), 260);
      } catch (err) {
        $('#ex-foto-st', p).textContent = err?.message || 'Erro ao ler o laudo.';
      }
    };
    const camLbl = p.querySelector('input[capture="environment"]')?.closest('label');
    ligarBotaoCamera(camLbl, { titulo: 'Foto do laudo', aoCapturar: (blob) => lerArqs([blob]) });
    p.querySelectorAll('input[type=file]').forEach((inp) => {
      inp.onchange = () => lerArqs([...(inp.files || [])].slice(0, 3));
    });
  };

  el.onclick = async (e) => {
    if (e.target.closest('[data-ex-novo]')) return abrirEditorExame(null, false);
    if (e.target.closest('[data-ex-foto]')) return abrirLeituraFoto();
    const ver = e.target.closest('[data-ex-ver]');
    if (ver) { analitoGraf = ver.dataset.exVer; pintar(); el.querySelector('.ex-chart-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    const ed = e.target.closest('[data-ex-edit]');
    if (ed) {
      const reg = registros.find((x) => x.id === ed.dataset.exEdit);
      if (reg) abrirEditorExame(reg, false);
      return;
    }
    const del = e.target.closest('[data-ex-del]');
    if (del) {
      const antes = [...registros];
      const rem = registros.find((x) => x.id === del.dataset.exDel);
      if (!rem) return;
      registros = await salvarExames(registros.filter((x) => x.id !== rem.id));
      pintar();
      aviso(`Coleta de ${fmtData(rem.data)} removida.`, { acao: async () => { registros = await salvarExames(antes); pintar(); } });
    }
  };

  pintar();
}
