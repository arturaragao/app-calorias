// views/restaurante.js — "Comer fora": foto do cardápio → a IA lista os pratos (estimativa por porção) →
// o app escolhe, no aparelho, o que melhor cabe no que falta no dia. O lançamento fica marcado como estimativa.

import { estado, lerDia, gravarDia, pesoAtual } from '../state.js';
import { totalDia, ehTreino, criarItemRapido, adicionarItem, distribuicaoRefeicoes } from '../diary.js';
import { metaDoDia } from '../goals.js';
import { erroCombinacao, fracaoProximaRefeicao } from '../inteligencia.js';
import { estimarRestaurante, motorIA, rotuloCota, lerRascunhosMidia, salvarRascunhoMidia, removerRascunhoMidia } from '../ia.js';
import { comprimirDataUrl, dataUrlParaBlob } from '../photos.js';
import { ligarBotaoCamera } from './camera.js';
import { abrirFolha, fecharFolha, aviso, confirmar, esc, ic, ICONES, $, $$, vibrar } from '../ui.js';
import { fmtKcal, fmtMacro, fmtNum, uid } from '../utils.js';
import { refeicaoPeloHorario } from './sugestao.js';
import { entregarImagem } from './foto-ia.js';
import { db } from '../db.js';

export async function folhaRestaurante({ data = estado.dataAtual, refId = refeicaoPeloHorario(), aoLancar, aoDescartar, arquivo = null, rascunhoId = null } = {}) {
  const rascSalvo = rascunhoId
    ? (await lerRascunhosMidia(db).catch(() => ({ itens: [] }))).itens.find((x) => x.id === rascunhoId)
    : null;
  if (rascSalvo?.meta?.data) data = rascSalvo.meta.data;
  if (rascSalvo?.meta?.refId) refId = rascSalvo.meta.refId;
  if (!(await motorIA({ comImagem: true }))) {
    return aviso('Entre na sua conta Google no topo do app (ou confira Configurações › IA) para analisar esta foto.');
  }
  const rascId = rascSalvo?.id || rascunhoId || uid();
  let ocupado = false;
  const p = abrirFolha('Restaurante', `
    <p class="mudo" style="margin-top:-4px">Fotografe o cardápio: o app sugere o prato que melhor cabe no que falta hoje. Valores são estimativas da IA.</p>
    ${rascSalvo?.fotos?.[0] ? `<img src="${esc(rascSalvo.fotos[0])}" alt="Cardápio salvo" class="ia-foto" decoding="async">` : ''}
    ${rascSalvo?.erro ? `<p class="erro">${esc(rascSalvo.erro)}</p>` : ''}
    ${rascSalvo?.fotos?.[0] ? `<button type="button" class="btn prim bloco" data-retomar-rest style="margin-bottom:8px">Analisar foto salva</button>
      <button type="button" class="btn texto perigo bloco" data-descartar-rest style="margin-bottom:8px">Descartar foto salva</button>` : ''}
    <div class="grade2"><label class="btn ${rascSalvo?.fotos?.[0] ? 'suave' : 'prim'}">${ICONES.camera} ${rascSalvo?.fotos?.[0] ? 'Nova foto' : 'Fotografar'}<input type="file" accept="image/*" capture="environment" hidden></label>
      <label class="btn">Da galeria<input type="file" accept="image/*" hidden></label></div>
    <p class="mudo ia-cota" id="cota"></p>`, { foco: false });
  rotuloCota({ comImagem: true }).then((t) => { if ($('#cota', p)) $('#cota', p).textContent = t; }).catch(() => {});
  const executarRest = async (blob, dataUrl) => {
    if (ocupado) return;
    ocupado = true;
    await salvarRascunhoMidia(db, {
      id: rascId,
      tipo: 'restaurante',
      titulo: 'Cardápio de restaurante',
      fotos: [dataUrl],
      meta: { data, refId },
      erro: '',
    }).catch(() => {});
    if (!p.isConnected) return;
    p.innerHTML = p.innerHTML.split('</h2>')[0] + `</h2><img src="${esc(dataUrl)}" alt="" class="ia-foto" decoding="async"><p class="mudo" role="status">Lendo o cardápio…</p>`;
    try {
      const r = await estimarRestaurante(blob);
      if (!p.isConnected) return;
      await escolher(p, r, { data, refId, aoLancar, aoDescartar, rascunhoId: rascId });
    } catch (e) {
      await salvarRascunhoMidia(db, { id: rascId, erro: e?.message || 'Erro ao ler o cardápio.' }).catch(() => {});
      if (!p.isConnected) return;
      p.insertAdjacentHTML('beforeend', `<p class="erro">${esc(e.message)}</p>
        <p class="mudo">Foto salva no aparelho e na nuvem — você pode tentar de novo agora ou depois.</p>
        <button type="button" class="btn prim bloco" data-retry-rest style="margin-top:8px">Tentar de novo</button>`);
      p.querySelector('[data-retry-rest]').onclick = () => {
        fecharFolha();
        setTimeout(() => folhaRestaurante({ data, refId, aoLancar, aoDescartar, rascunhoId: rascId }), 300);
      };
    }
  };
  const processarArq = async (arq) => {
    if (ocupado) return;
    let blob, dataUrl;
    try { ({ blob, dataUrl } = await comprimirDataUrl(arq, { max: 896, qualidade: 0.68 })); } catch { return aviso('Não consegui ler essa imagem.'); }
    await executarRest(blob, dataUrl);
  };
  p.onclick = async (e) => {
    if (e.target.closest('[data-retomar-rest]') && rascSalvo?.fotos?.[0] && !ocupado) {
      const btn = e.target.closest('[data-retomar-rest]');
      btn.disabled = true;
      try {
        const blob = await dataUrlParaBlob(rascSalvo.fotos[0]);
        await executarRest(blob, rascSalvo.fotos[0]);
      } catch {
        ocupado = false;
        btn.disabled = false;
        aviso('Não consegui abrir a foto salva.');
      }
      return;
    }
    if (e.target.closest('[data-descartar-rest]') && !ocupado) {
      if (!(await confirmar('Descartar esta foto salva?', { titulo: 'Descartar rascunho', ok: 'Descartar', perigo: true }))) return;
      await removerRascunhoMidia(db, rascId).catch(() => {});
      fecharFolha();
      aviso('Rascunho descartado');
      aoDescartar?.();
    }
  };
  const camLbl = p.querySelector('input[capture="environment"]')?.closest('label');
  ligarBotaoCamera(camLbl, { titulo: 'Fotografar cardápio', aoCapturar: processarArq });
  $$('input[type=file]', p).forEach((inp) => {
    inp.onchange = async () => {
      const arq = inp.files[0];
      if (arq) await processarArq(arq);
    };
  });
  if (arquivo) entregarImagem(p, arquivo);
}

/** Ranqueia os pratos pelo que falta na refeição (parcela do restante do dia) e oferece lançar. */
async function escolher(p, { itens, obs }, { data, refId, aoLancar, aoDescartar, rascunhoId }) {
  const dia = await lerDia(data), refs = estado.config.refeicoes;
  const meta = metaDoDia(estado.metas, data, await pesoAtual(), { treino: ehTreino(dia) });
  const tot = totalDia(dia);
  const vazias = new Set(refs.filter((r) => !(dia.refeicoes[r.id] || []).filter((i) => !i.planejado).length).map((r) => r.id));
  const fr = fracaoProximaRefeicao(refId, refs.map((r) => r.id), vazias, distribuicaoRefeicoes(refs, estado.config.distRef));
  const alvo = Object.fromEntries(['kcal', 'prot', 'carb', 'gord'].map((k) => [k, Math.max(0, (meta[k] - tot[k]) * fr)]));
  const ord = itens.map((it) => ({ it, e: erroCombinacao({ kcal: it.kcal, prot: it.prot, carb: it.carb, gord: it.gord }, alvo) })).sort((a, b) => a.e - b.e);
  const nomeRef = refs.find((r) => r.id === refId)?.nome || '';
  p.innerHTML = p.innerHTML.split('</h2>')[0] + `</h2>
    <p class="mudo" style="margin-top:-4px">Para o ${esc(nomeRef.toLowerCase())}: alvo ≈ <b class="num">${fmtKcal(alvo.kcal)} kcal</b> · P ${fmtMacro(alvo.prot)} g (parte do que falta hoje).</p>
    ${obs ? `<p class="nota">${esc(obs)}</p>` : ''}
    ${ord.length ? ord.map((x, i) => `<div class="rest-prato${i === 0 ? ' melhor' : ''}">
      ${i === 0 ? `<span class="chip">${ic('target', 'p')} melhor para o que falta</span>` : ''}
      <div class="fr-lin"><b>${esc(x.it.nome)}</b><span class="num">${fmtKcal(x.it.kcal)} kcal</span></div>
      <p class="mudo num" style="margin:2px 0 6px">≈ ${fmtNum(Math.round(x.it.g || 0))} g · P ${fmtMacro(x.it.prot)} · C ${fmtMacro(x.it.carb)} · G ${fmtMacro(x.it.gord)}</p>
      <button type="button" class="btn ${i === 0 ? 'prim' : ''} bloco peq" data-lancar-prato="${i}">Lançar no ${esc(nomeRef.toLowerCase())}</button></div>`).join('')
      : '<p class="erro">Nenhum prato reconhecido. A foto ficou salva para tentar de novo.</p><button type="button" class="btn prim bloco" data-retry-vazio style="margin-top:8px">Tentar de novo</button>'}`;
  if (!ord.length && rascunhoId) {
    salvarRascunhoMidia(db, { id: rascunhoId, erro: 'Nenhum prato reconhecido na foto.' }).catch(() => {});
  }
  p.onclick = async (e) => {
    if (e.target.closest('[data-retry-vazio]')) {
      fecharFolha();
      setTimeout(() => folhaRestaurante({ data, refId, aoLancar, aoDescartar, rascunhoId }), 300);
      return;
    }
    const b = e.target.closest('[data-lancar-prato]');
    if (!b) return;
    const it = ord[Number(b.dataset.lancarPrato)].it;
    const antes = await lerDia(data);
    const item = { ...criarItemRapido({ nome: `${it.nome} (restaurante, ≈${fmtNum(Math.round(it.g || 0))} g)`, kcal: it.kcal, prot: it.prot, carb: it.carb, gord: it.gord, fibra: it.fibra, sodio_mg: null }),
      fonte: 'Restaurante (estimativa IA)', estimativa: true };
    await gravarDia(adicionarItem(antes, refId, nomeRef, item));
    if (rascunhoId) await removerRascunhoMidia(db, rascunhoId).catch(() => {});
    vibrar(15);
    fecharFolha();
    await aoLancar?.();
    aviso(`${it.nome} → ${nomeRef} (estimativa)`, { acao: async () => { await gravarDia(antes); aoLancar?.(); } });
  };
}
