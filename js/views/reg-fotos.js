// views/reg-fotos.js — fotos de progresso corporal (frente/lado/costas por data) e comparação antes × depois.
// Guardadas na store "photos" com chave "corpo|AAAA-MM-DD" -> { fotos: [{ id, blob, pose, ts }] } (entram no backup com fotos).

import { db } from '../db.js';
import { estado, salvarConfig } from '../state.js';
import { comprimir, urlMiniatura } from '../photos.js';
import { ligarBotaoCamera } from './camera.js';
import { lerPesos } from './reg-peso.js';
import { lerDobras } from './reg-dobras.js';
import { motorIA, avaliarCorpoIA } from '../ia.js';
import { SUBMUSCULO_POR_ID } from '../exercicios.js';
import { criarProjeto } from '../projetos.js';
import { ic } from '../icones.js';
import { $, $$, esc, aviso, abrirFolha, fecharFolha, ICONES, vibrar, confirmar } from '../ui.js';
import { chaveData, fmtData, fmtNum, uid } from '../utils.js';

export const POSES = [['frente', 'Frente'], ['lado', 'Lado'], ['costas', 'Costas']];
const PREFIXO = 'corpo|';
const nomePose = (p) => POSES.find(([v]) => v === p)?.[1] || p;

async function lerTudo() {
  return (await db.getAll('photos')).filter(([k]) => k.startsWith(PREFIXO))
    .map(([k, v]) => ({ data: k.slice(PREFIXO.length), fotos: v.fotos })).filter((r) => r.fotos.length)
    .sort((a, b) => (a.data < b.data ? 1 : -1));
}
async function gravar(data, fotos) {
  if (fotos.length) await db.put('photos', PREFIXO + data, { fotos }); else await db.del('photos', PREFIXO + data);
}

let urls = [];
const url = (blob) => { const u = URL.createObjectURL(blob); urls.push(u); return u; };
const liberar = () => { urls.forEach((u) => URL.revokeObjectURL(u)); urls = []; };

export async function render(el) {
  liberar();
  const regs = await lerTudo();
  const pesos = await lerPesos();
  const pesoEm = (data) => pesos.find((p) => p.data === data)?.kg;
  const comPose = (pose) => regs.filter((r) => r.fotos.some((f) => f.pose === pose));
  let pose = POSES.find(([p]) => comPose(p).length >= 2)?.[0] || 'frente';

  el.innerHTML = `<button class="btn prim bloco" data-nova>${ICONES.camera} Adicionar fotos de hoje</button>
    ${regs.length ? `<button class="btn suave bloco" data-avaliar-ia style="margin-top:8px">${ic('sparkles', 'p')} Avaliar composição muscular (IA)</button>` : ''}
    <div id="eval-hist" style="margin-top:12px"></div>
    <div class="card" id="comp" style="margin-top:12px"></div>
    <div id="lista"></div>
    <p class="mudo">Dica: mesma luz, mesmo lugar, mesma distância e de manhã. As fotos ficam só neste aparelho
      (e no backup, se você marcar “incluir fotos”).</p>`;

  const desenharAvaliacoes = async () => {
    const box = $('#eval-hist', el);
    if (!box) return;
    const rows = (await db.getAll('evaluations')).map(([, v]) => v).filter(Boolean)
      .sort((a, b) => (b.ts || 0) - (a.ts || 0));
    if (!rows.length) { box.innerHTML = ''; return; }
    const ult = rows[0];
    const prios = (ult.prioridadesMusculares || []).map((id) => SUBMUSCULO_POR_ID[id]?.curto || id);
    box.innerHTML = `<div class="card">
      <div class="card-tit"><h2>Última avaliação muscular</h2><span class="mudo">${fmtData(ult.data)}</span></div>
      <p style="margin:0 0 8px;font-size:var(--fs-14)">${esc(ult.resumo)}</p>
      ${ult.simetria ? `<p class="mudo" style="margin:0 0 8px"><b>Simetria:</b> ${esc(ult.simetria)}</p>` : ''}
      ${ult.pontosFortes?.length ? `<p class="mudo" style="margin:0 0 8px"><b>Pontos fortes:</b> ${ult.pontosFortes.map(esc).join(' · ')}</p>` : ''}
      ${prios.length ? `<p class="mudo" style="margin:0 0 6px"><b>Prioridades sugeridas:</b></p>
        <div class="tr-radar-lista" style="margin-bottom:10px">${prios.map((n) => `<span class="tr-pilula azul">${esc(n)}</span>`).join('')}</div>` : ''}
      ${ult.recomendacaoFase ? `<p class="mudo" style="margin:0 0 10px">${esc(ult.recomendacaoFase)}</p>` : ''}
      ${prios.length ? `<button type="button" class="btn suave bloco" data-aplicar-eval="${esc(ult.id)}">Aplicar prioridades ao Projeto & Treino</button>` : ''}
    </div>`;
  };
  desenharAvaliacoes().catch(() => {});

  const desenharComp = () => {
    const ds = comPose(pose);
    const c = $('#comp', el);
    if (ds.length < 2) {
      c.innerHTML = `<h2 style="margin-bottom:6px">Antes × depois</h2>
        <p class="mudo" style="margin:0">Com fotos de duas datas na mesma posição, a comparação aparece aqui.</p>`;
      return;
    }
    const opts = (sel) => ds.map((r) => `<option value="${r.data}" ${r.data === sel ? 'selected' : ''}>${fmtData(r.data)}</option>`).join('');
    const a = c.dataset.a && ds.some((r) => r.data === c.dataset.a) ? c.dataset.a : ds.at(-1).data;
    const b = c.dataset.b && ds.some((r) => r.data === c.dataset.b) ? c.dataset.b : ds[0].data;
    const foto = (d) => ds.find((r) => r.data === d).fotos.filter((f) => f.pose === pose).at(-1);
    const pa = pesoEm(a), pb = pesoEm(b);
    c.innerHTML = `<div class="card-tit"><h2>Antes × depois</h2>
        <select id="c-pose" style="width:auto;min-height:40px">${POSES.map(([v, r]) => `<option value="${v}" ${v === pose ? 'selected' : ''}>${r}</option>`).join('')}</select></div>
      <div class="grade2"><label class="campo"><span>Antes</span><select id="c-a">${opts(a)}</select></label>
        <label class="campo"><span>Depois</span><select id="c-b">${opts(b)}</select></label></div>
      <div class="antes-depois" id="ad"><img decoding="async" src="${url(foto(a).blob)}" alt="Antes, ${fmtData(a)}">
        <img decoding="async" src="${url(foto(b).blob)}" alt="Depois, ${fmtData(b)}" class="depois" style="clip-path:inset(0 0 0 50%)">
        <div class="divisa" style="left:50%"></div><span class="rot-a">${dd(a)}</span><span class="rot-b">${dd(b)}</span></div>
      <input type="range" id="c-r" min="0" max="100" value="50" aria-label="Arraste para comparar" style="width:100%">
      ${pa != null && pb != null ? `<p class="mudo" style="margin:4px 0 0">Peso: ${fmtNum(pa)} → ${fmtNum(pb)} kg (${pb - pa > 0 ? '+' : pb - pa < 0 ? '−' : ''}${fmtNum(Math.abs(Math.round((pb - pa) * 10) / 10))} kg)</p>` : ''}`;
    $('#c-r', c).oninput = (e) => {
      const v = e.target.value;
      $('.depois', c).style.clipPath = `inset(0 0 0 ${v}%)`;
      $('.divisa', c).style.left = v + '%';
    };
    $('#c-pose', c).onchange = (e) => { pose = e.target.value; delete c.dataset.a; delete c.dataset.b; desenharComp(); };
    $('#c-a', c).onchange = (e) => { c.dataset.a = e.target.value; desenharComp(); };
    $('#c-b', c).onchange = (e) => { c.dataset.b = e.target.value; desenharComp(); };
  };
  const dd = (d) => fmtData(d).slice(0, 5);

  $('#lista', el).innerHTML = regs.length ? regs.map((r) => `<div class="card"><div class="card-tit"><h2>${fmtData(r.data)}</h2>
      ${pesoEm(r.data) != null ? `<span class="mudo num">${fmtNum(pesoEm(r.data))} kg</span>` : ''}</div>
      <div class="fotos-corpo">${r.fotos.map((f) => `<button data-ver="${r.data}|${f.id}" aria-label="${nomePose(f.pose)} em ${fmtData(r.data)}">
        <img decoding="async" loading="lazy" data-mini="${r.data}|${f.id}" alt=""><span>${nomePose(f.pose)}</span></button>`).join('')}</div></div>`).join('')
    : '<p class="mudo" style="text-align:center;margin:18px 0">Nenhuma foto ainda.</p>';
  // grade com miniaturas (leves); a foto inteira só ao abrir
  for (const img of el.querySelectorAll('img[data-mini]')) {
    const [d, id] = img.dataset.mini.split('|');
    const f = regs.find((r) => r.data === d)?.fotos.find((x) => x.id === id);
    if (f) urlMiniatura(f.blob).then((u) => { img.src = u; });
  }
  desenharComp();

  el.onclick = async (e) => {
    if (e.target.closest('[data-nova]')) return folhaNova(() => render(el));
    const apEv = e.target.closest('[data-aplicar-eval]');
    if (apEv) {
      const ev = await db.get('evaluations', apEv.dataset.aplicarEval);
      if (!ev?.prioridadesMusculares?.length) return;
      const atual = estado.config.projeto;
      estado.config.projeto = atual
        ? { ...atual, prioridades: ev.prioridadesMusculares.slice(0, 4) }
        : criarProjeto({ fase: 'recomposicao', pesoInicial: pesos.at(-1)?.kg || estado.perfil?.peso || 0, prioridades: ev.prioridadesMusculares.slice(0, 4) });
      await salvarConfig();
      aviso('Prioridades aplicadas ao Projeto e ao Radar do Treino.');
      return;
    }
    if (e.target.closest('[data-avaliar-ia]')) {
      const motor = await motorIA({ comImagem: true, preferirPrivada: true });
      if (!motor) return aviso('Configure a Ponte Privada (PC) ou uma chave do Gemini em Configurações › IA.');
      let permitirExterno = false;
      if (motor === 'gemini') {
        const ok = await confirmar(
          'A Ponte Privada não está configurada. Deseja enviar as fotos mais recentes ao Gemini na cota gratuita? (Na camada gratuita do Google, as imagens podem ser usadas para melhorar o serviço.)',
          { titulo: 'Privacidade das fotos corporais', ok: 'Enviar mesmo assim' },
        );
        if (!ok) return;
        permitirExterno = true;
      } else if (motor === 'local') {
        const ok = await confirmar(
          'As fotos serão analisadas pela IA local do navegador neste aparelho. Se ela não estiver disponível, deseja permitir o envio ao Gemini na cota gratuita?',
          { titulo: 'Privacidade das fotos corporais', ok: 'Continuar' },
        );
        if (!ok) return;
        permitirExterno = true;
      }
      const btn = e.target.closest('[data-avaliar-ia]');
      btn.disabled = true; btn.textContent = 'Analisando composição muscular…';
      try {
        const maisRec = regs[0];
        const blobs = maisRec.fotos.slice(0, 3).map((f) => f.blob);
        const dobras = await lerDobras().catch(() => []);
        const ultD = dobras.at(-1);
        const ctx = {
          pesoKg: pesos.at(-1)?.kg || estado.perfil?.peso || null,
          alturaCm: estado.perfil?.altura || null,
          gorduraPct: ultD?.pct ?? null,
          massaMagraKg: ultD?.mMagra ?? null,
          faseProjeto: estado.config.projeto?.fase || 'nao_definida',
          poses: maisRec.fotos.slice(0, 3).map((f) => f.pose),
        };
        const res = await avaliarCorpoIA(blobs, ctx, { permitirExterno });
        const registro = { id: `ev-${Date.now()}`, data: maisRec.data, ts: Date.now(), ...res };
        await db.put('evaluations', registro.id, registro);
        aviso('Avaliação muscular concluída!');
        await desenharAvaliacoes();
      } catch (err) {
        aviso(err.message || 'Erro ao avaliar fotos.');
      } finally {
        btn.disabled = false; btn.innerHTML = `${ic('sparkles', 'p')} Avaliar composição muscular (IA)`;
      }
      return;
    }
    const v = e.target.closest('[data-ver]');
    if (v) {
      const [data, id] = v.dataset.ver.split('|');
      const r = regs.find((x) => x.data === data), f = r.fotos.find((x) => x.id === id);
      const p = abrirFolha(`${nomePose(f.pose)} · ${fmtData(data)}`, `<img decoding="async" src="${url(f.blob)}" alt="" style="width:100%;border-radius:12px">
        <button class="btn perigo bloco" data-apagar style="margin-top:10px">Apagar foto</button>`);
      $('[data-apagar]', p).onclick = async () => {
        if (!(await confirmar('Apagar esta foto?', { titulo: 'Apagar foto', ok: 'Apagar', perigo: true }))) return;
        const antes = r.fotos;
        await gravar(data, antes.filter((x) => x.id !== id));
        fecharFolha(); render(el);
        aviso('Foto apagada', { acao: async () => { await gravar(data, antes); render(el); } });
      };
    }
  };
}

function folhaNova(depois) {
  const p = abrirFolha('Fotos de progresso', `<label class="campo"><span>Data</span><input type="date" name="data" value="${chaveData()}" max="${chaveData()}"></label>
    ${POSES.map(([v, r]) => `<div class="linha pose-linha" data-pose="${v}"><b style="flex:1">${r}</b><span class="mudo" data-ok></span>
      <label class="btn peq" data-cam-pose="${v}">${ICONES.camera} Câmera<input type="file" accept="image/*" capture="environment" hidden></label>
      <label class="btn peq suave">Galeria<input type="file" accept="image/*" hidden></label></div>`).join('')}
    <p class="mudo">Abre a câmera traseira direto (ou use o botão de inverter se preferir frontal). Uma foto por posição; tirar de novo substitui.</p>
    <button class="btn prim bloco" data-fim>Concluir</button>`, { foco: false });
  const salvarFotoPose = async (pose, arq, rowEl) => {
    const data = $('[name=data]', p).value || chaveData();
    try {
      const blob = await comprimir(arq);
      const atual = ((await db.get('photos', PREFIXO + data)) || { fotos: [] }).fotos.filter((f) => f.pose !== pose);
      atual.push({ id: uid(), blob, pose, ts: Date.now() });
      await gravar(data, atual);
      const okEl = rowEl?.querySelector('[data-ok]');
      if (okEl) okEl.textContent = 'Salva';
      vibrar(10);
    } catch (err) { console.error(err); aviso('Não consegui salvar essa foto.'); }
  };
  p.querySelectorAll('[data-cam-pose]').forEach((lbl) => {
    const rowEl = lbl.closest('[data-pose]');
    ligarBotaoCamera(lbl, {
      titulo: `Foto: ${rowEl?.querySelector('b')?.textContent || 'Progresso'}`,
      aoCapturar: (blob) => salvarFotoPose(lbl.dataset.camPose, blob, rowEl),
    });
  });
  p.onchange = async (e) => {
    const inp = e.target.closest('input[type=file]');
    if (!inp?.files[0]) return;
    const rowEl = inp.closest('[data-pose]');
    await salvarFotoPose(rowEl.dataset.pose, inp.files[0], rowEl);
    inp.value = '';
  };
  $('[data-fim]', p).onclick = () => { fecharFolha(); depois(); };
}
