// views/foto-ia.js — IA (Gemini): estimar prato por foto ou por texto e lançar; ler rótulo para "Meus alimentos".
// A IA identifica os alimentos e estima o peso; quando há correspondência na base (TACO/Meus alimentos),
// os nutrientes vêm da tabela (item normal, com gramas editáveis no diário). Sem correspondência, usa os valores da IA.

import { estado, lerDia, gravarDia, salvarConfig } from '../state.js';
import { db } from '../db.js';
import { consultarPorcaoAprendida, atualizarPorcaoAprendida } from '../nutri-plus.js';
import { ic } from '../icones.js';
import { criarItem, criarItemRapido, adicionarItem, nutrientesPorGramas, NUTRIENTES } from '../diary.js';
import { comprimir, comprimirDataUrl, dataUrlParaBlob, fotosDe, gravarFotos } from '../photos.js';
import {
  estimarFoto, estimarTexto, estimarCardapio, lerRotulo, salvarChave, chaveValida, motorIA, rotuloCota,
  lerPonte, salvarPonte, verificarPonteRapido, motorPonteEfetivo,
  lerRascunhoRotulo, salvarRascunhoRotulo, limparRascunhoRotulo, rascunhoTemConteudo, normalizarRascunhoRotulo,
  lerRascunhosMidia, salvarRascunhoMidia, removerRascunhoMidia,
  normalizarRotuloMulti, promptExternoRotulo, parsearJsonExterno,
  LIMITES_ROTULO_100G,
} from '../ia.js';
import { ligarBotaoCamera } from './camera.js';
import { catalogo, registrarRecente, salvarReceita, salvarAlimento, avisoKcalMacros, nomesExistentes } from '../custom.js';
import { correspondencias, carregarBase } from '../foods.js';
import { MICROS } from '../micros.js';
import { classificarUltraprocessado } from '../nutricao.js';
import { aplicarEquivalenteNoAlimento, salvarEquivalenteKv, escolherEquivalenteAuto } from '../micros.js';
import { montarSeletorEquivalente } from './micros-ui.js';
import { folhaAlimento } from './alimento-form.js';
import { abrirFolha, fecharFolha, aviso, confirmar, esc, $, $$, ICONES, vibrar, registrarReabridor } from '../ui.js';
import { marcarFolhaAberta, limparFolhaAberta } from '../rascunhos.js';
import { fmtKcal, fmtMacro, fmtNum, lerNumero, normalizar, uid } from '../utils.js';
import { suportaVoz, ditar } from '../voz.js';

const IA = 'ia';   // valor do seletor de fonte = "estimativa da IA"

// ---------- Imagem vinda de fora (compartilhar para o app) ou da área de transferência ----------

/** Coloca o arquivo no campo de imagem da folha e dispara o mesmo fluxo da galeria. */
export function entregarImagem(p, arquivo) {
  const inp = [...p.querySelectorAll('input[type=file]')].pop();
  if (!inp || !arquivo) return;
  const dt = new DataTransfer();
  dt.items.add(arquivo instanceof File ? arquivo : new File([arquivo], 'imagem.jpg', { type: arquivo.type || 'image/jpeg' }));
  inp.files = dt.files;
  inp.dispatchEvent(new Event('change'));
}

const BOTAO_COLAR = `<button type="button" class="btn texto bloco" data-colar>${ic('clipboard-paste')} Colar imagem copiada</button>`;
/** Plano B do compartilhamento: imagem copiada (print, foto) colada direto na folha. */
function ligarColar(p) {
  const b = p.querySelector('[data-colar]');
  if (!b) return;
  if (!navigator.clipboard?.read) { b.hidden = true; return; }
  b.onclick = async () => {
    try {
      for (const item of await navigator.clipboard.read()) {
        const tipo = item.types.find((t) => t.startsWith('image/'));
        if (tipo) return entregarImagem(p, new File([await item.getType(tipo)], 'colada', { type: tipo }));
      }
      aviso('Não há imagem copiada.');
    } catch { aviso('Não consegui ler a área de transferência. Permita o acesso ou use "Da galeria".'); }
  };
}

// ---------- Entradas ----------

/** Linha discreta com o motor e as chamadas restantes do dia (8.4). */
async function mostrarCota(p, comImagem) {
  const t = await rotuloCota({ comImagem }).catch(() => '');
  if (!t || !p.isConnected) return;
  p.querySelector('.ia-cota')?.remove();
  p.querySelector('h2')?.insertAdjacentHTML('afterend', `<p class="mudo ia-cota">${esc(t)}</p>`);
}

function avisarSemIA() {
  aviso('Entre na sua conta Google no topo do app (ou confira Configurações › IA) para usar a IA.', { ms: 4500 });
}

/** Foto do prato. `aoLancar` redesenha a tela de origem depois de lançar (ou desfazer). */
export async function folhaFotoIA({ data = estado.dataAtual, refId = estado.refeicaoAlvo, aoLancar, aoDescartar, arquivo = null, rascunhoId = null } = {}) {
  const rascSalvo = rascunhoId
    ? (await lerRascunhosMidia(db).catch(() => ({ itens: [] }))).itens.find((x) => x.id === rascunhoId)
    : null;
  if (rascSalvo?.meta?.data) data = rascSalvo.meta.data;
  if (rascSalvo?.meta?.refId) refId = rascSalvo.meta.refId;
  if (!(await motorIA({ comImagem: true }))) return avisarSemIA();
  const rascId = rascSalvo?.id || rascunhoId || uid();
  const urlsAtivas = new Set();
  const criarUrl = (blob) => { const u = URL.createObjectURL(blob); urlsAtivas.add(u); return u; };
  const revogarUrls = () => { for (const u of urlsAtivas) URL.revokeObjectURL(u); urlsAtivas.clear(); };
  let descartado = false;
  let ocupado = false;
  let metaSuja = false;
  const p = abrirFolha('Estimar por foto (IA)', `
    <div class="grade2"><label class="btn suave">${ICONES.camera} Tirar foto<input type="file" accept="image/*" capture="environment" hidden></label>
      <label class="btn">Da galeria<input type="file" accept="image/*" hidden></label></div>
    ${BOTAO_COLAR}
    <div class="fotos-sel" id="fotos-sel" aria-live="polite"></div>
    ${rascSalvo?.erro ? `<p class="erro">${esc(rascSalvo.erro)}</p>` : ''}
    <label class="campo"><span>Referência de escala (opcional)</span><select name="escala">
      <option value="">Nenhuma</option><option value="o prato raso tem cerca de 26 cm de diâmetro">Prato raso de 26 cm</option>
      <option value="há um garfo comum de cerca de 19 cm na foto">Garfo ou talher na foto</option></select></label>
    <label class="campo"><span>Dica (opcional)</span><input type="text" name="dica" maxlength="120" placeholder="ex.: 2 ovos mexidos com manteiga, pão francês" value="${esc(rascSalvo?.meta?.dica || '')}"></label>
    <label class="linha-chave"><span>Guardar a foto na refeição</span><span class="chave"><input type="checkbox" name="guardar" checked><i></i></span></label>
    <button type="button" class="btn prim bloco" data-estimar disabled>Tire ou escolha até 3 fotos</button>
    ${rascSalvo ? '<button type="button" class="btn texto perigo bloco" data-descartar-prato style="margin-top:4px">Descartar fotos salvas</button>' : ''}
    <p class="mudo">Até 3 ângulos do mesmo prato melhoram o peso. Toda foto fica salva automaticamente no aparelho e na nuvem até você lançar ou descartar.</p>`, {
    foco: false,
    fechar: () => {
      if (metaSuja && !descartado && fotos.length) persistirPrato();
      revogarUrls();
    },
  });
  if (rascSalvo?.meta?.escala) $('[name=escala]', p).value = rascSalvo.meta.escala;
  mostrarCota(p, true);
  const fotos = [];   // { blob, url, dataUrl }
  const persistirPrato = async (erro = '') => {
    metaSuja = false;
    try {
      if (!fotos.length) await removerRascunhoMidia(db, rascId);
      else await salvarRascunhoMidia(db, {
        id: rascId,
        tipo: 'prato',
        titulo: 'Foto do prato',
        fotos: fotos.map((f) => f.dataUrl),
        meta: { data, refId, dica: $('[name=dica]', p)?.value?.trim() || '', escala: $('[name=escala]', p)?.value || '' },
        erro,
      });
    } catch {}
  };
  const desenharFotos = () => {
    $('#fotos-sel', p).innerHTML = fotos.map((f, i) => `<span class="foto-mini"><img decoding="async" src="${esc(f.url)}" alt="Foto ${i + 1}">
      <button type="button" class="ico" data-tirar-foto="${i}" aria-label="Tirar a foto ${i + 1}">${ic('x')}</button></span>`).join('');
    const b = $('[data-estimar]', p);
    b.disabled = !fotos.length || ocupado;
    b.textContent = fotos.length ? `Estimar com ${fotos.length} foto${fotos.length > 1 ? 's' : ''}` : 'Tire ou escolha até 3 fotos';
    $$('input[type=file]', p).forEach((i) => { i.closest('label').classList.toggle('desab', fotos.length >= 3); i.disabled = fotos.length >= 3; });
  };
  if (rascSalvo?.fotos?.length) {
    for (const dUrl of rascSalvo.fotos) {
      try {
        const blob = await dataUrlParaBlob(dUrl);
        fotos.push({ blob, dataUrl: dUrl, url: criarUrl(blob) });
      } catch {}
    }
    if (p.isConnected) desenharFotos();
  }
  const adicionarArqFoto = async (arq) => {
    if (!arq || fotos.length >= 3 || ocupado) return;
    try {
      const { blob, dataUrl } = await comprimirDataUrl(arq, { max: 896, qualidade: 0.68 });
      fotos.push({ blob, dataUrl, url: criarUrl(blob) });
    } catch { return aviso('Não consegui ler essa imagem.'); }
    desenharFotos();
    await persistirPrato();
  };
  ligarBotaoCamera(p.querySelector('input[capture="environment"]')?.closest('label'), {
    titulo: 'Foto do prato',
    aoCapturar: adicionarArqFoto,
  });
  $$('input[type=file]', p).forEach((inp) => {
    inp.onchange = async () => {
      const arq = inp.files[0];
      inp.value = '';
      await adicionarArqFoto(arq);
    };
  });
  p.addEventListener('input', (e) => { if (e.target.name === 'dica') metaSuja = true; });
  p.addEventListener('change', (e) => {
    if (e.target.name === 'escala' && fotos.length) { metaSuja = true; persistirPrato(); }
  });
  p.addEventListener('focusout', (e) => {
    if (e.target.name === 'dica' && metaSuja && fotos.length && !descartado) persistirPrato();
  });
  p.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-tirar-foto]');
    if (t && !ocupado) {
      const [f] = fotos.splice(Number(t.dataset.tirarFoto), 1);
      URL.revokeObjectURL(f.url);
      urlsAtivas.delete(f.url);
      desenharFotos();
      await persistirPrato();
      return;
    }
    if (e.target.closest('[data-descartar-prato]') && !ocupado) {
      if (!(await confirmar('Descartar as fotos salvas deste prato?', { titulo: 'Descartar rascunho', ok: 'Descartar', perigo: true }))) return;
      descartado = true;
      metaSuja = false;
      fotos.length = 0;
      revogarUrls();
      await removerRascunhoMidia(db, rascId).catch(() => {});
      fecharFolha();
      aviso('Rascunho descartado');
      aoDescartar?.();
      return;
    }
    if (!e.target.closest('[data-estimar]') || !fotos.length || ocupado) return;
    ocupado = true;
    const btnEst = $('[data-estimar]', p);
    if (btnEst) btnEst.disabled = true;
    const dica = $('[name=dica]', p).value.trim(), guardar = $('[name=guardar]', p).checked, escala = $('[name=escala]', p).value;
    await persistirPrato('');
    if (!p.isConnected) return;
    const blob0 = fotos[0].blob, url0 = fotos[0].url, blobs = fotos.map((f) => f.blob);
    fotos.slice(1).forEach((f) => { URL.revokeObjectURL(f.url); urlsAtivas.delete(f.url); });
    await processar(p, () => estimarFoto(blobs, dica, escala), { blob: blob0, url: url0, guardar, data, refId, aoLancar,
      rascunhoId: rascId, origem: 'Foto (IA)', deNovo: () => folhaFotoIA({ data, refId, aoLancar, aoDescartar, rascunhoId: rascId }) });
  });
  ligarColar(p);
  if (arquivo) entregarImagem(p, arquivo);
}

/** Descrever o que comeu em texto livre (pode usar o microfone do teclado). */
export async function folhaTextoIA({ data = estado.dataAtual, refId = estado.refeicaoAlvo, aoLancar, texto = '' } = {}) {
  if (!(await motorIA())) return avisarSemIA();
  const p = abrirFolha('Descrever o que comeu (IA)', `<form id="ft" novalidate>
    <label class="campo"><span>O que você comeu?</span><textarea name="txt" rows="3" maxlength="400"
      placeholder="ex.: 2 ovos mexidos, 1 pão francês com manteiga e café com leite">${esc(texto)}</textarea></label>
    ${suportaVoz() ? '<button type="button" class="btn bloco" data-ditar>' + ic('mic') + ' Ditar</button>' : ''}
    <p class="mudo">${suportaVoz() ? 'Toque em Ditar e fale; toque de novo para parar.' : 'Dica: toque no microfone do teclado para ditar.'} Quantidades ajudam (“200 g de arroz”, “2 colheres”).</p>
    <p class="erro" id="erro"></p><button class="btn prim bloco">Estimar</button></form>`);
  mostrarCota(p, false);
  // ditado (Web Speech API): acrescenta ao que já estiver escrito
  let parar = null;
  const bDitar = $('[data-ditar]', p);
  if (bDitar) bDitar.onclick = () => {
    if (parar) return parar();
    const campo = $('[name=txt]', p), antes = campo.value.trim();
    bDitar.classList.add('gravando'); bDitar.innerHTML = ic('square') + ' Parar (ouvindo…)';
    vibrar(10);
    parar = ditar((final, parcial) => { campo.value = [antes, final, parcial].filter(Boolean).join(' ').slice(0, 400); }, (erro) => {
      parar = null;
      bDitar.classList.remove('gravando'); bDitar.innerHTML = ic('mic') + ' Ditar';
      if (erro) $('#erro', p).textContent = erro;
    });
  };
  $('#ft', p).onsubmit = async (e) => {
    e.preventDefault();
    parar?.();
    const txt = e.target.txt.value.trim();
    if (txt.length < 3) { $('#erro', p).textContent = 'Descreva o que comeu.'; return; }
    await processar(p, () => estimarTexto(txt), { data, refId, aoLancar, origem: 'Texto (IA)',
      deNovo: () => folhaTextoIA({ data, refId, aoLancar }) });
  };
}

/**
 * Foto de cardápio (lança no diário a porção usual de cada prato) ou de receita (cria uma receita com os
 * ingredientes que têm correspondência na TACO/Meus alimentos, para conferir no editor de receitas).
 * Escondida (sem chamar) se não houver IA do Chrome nem chave do Gemini.
 */
export async function folhaCardapioIA({ data = estado.dataAtual, refId = estado.refeicaoAlvo, aoLancar, aoDescartar, arquivo = null, tipoIni = 'cardapio', rascunhoId = null } = {}) {
  const rascSalvo = rascunhoId
    ? (await lerRascunhosMidia(db).catch(() => ({ itens: [] }))).itens.find((x) => x.id === rascunhoId)
    : null;
  if (rascSalvo?.meta?.data) data = rascSalvo.meta.data;
  if (rascSalvo?.meta?.refId) refId = rascSalvo.meta.refId;
  let tipo = rascSalvo?.meta?.tipoCardapio || tipoIni;
  if (!(await motorIA({ comImagem: true }))) return avisarSemIA();
  const rascId = rascSalvo?.id || rascunhoId || uid();
  const urlsAtivas = new Set();
  const criarUrl = (blob) => { const u = URL.createObjectURL(blob); urlsAtivas.add(u); return u; };
  const revogarUrls = () => { for (const u of urlsAtivas) URL.revokeObjectURL(u); urlsAtivas.clear(); };
  let ocupado = false;
  const p = abrirFolha('Cardápio ou receita (IA)', `
    <div class="seg" role="group"><button type="button" data-tipo="cardapio" aria-pressed="${tipo === 'cardapio'}">Cardápio</button>
      <button type="button" data-tipo="receita" aria-pressed="${tipo === 'receita'}">Receita</button></div>
    ${rascSalvo?.fotos?.[0] ? `<img src="${esc(rascSalvo.fotos[0])}" alt="Foto salva" class="ia-foto" style="margin-top:10px" decoding="async">` : ''}
    ${rascSalvo?.erro ? `<p class="erro">${esc(rascSalvo.erro)}</p>` : ''}
    ${rascSalvo?.fotos?.[0] ? `<button type="button" class="btn prim bloco" data-retomar-cardapio style="margin-top:8px">Analisar foto salva</button>
      <button type="button" class="btn texto perigo bloco" data-descartar-cardapio style="margin-top:4px">Descartar foto salva</button>` : ''}
    <div class="grade2" style="margin-top:10px"><label class="btn ${rascSalvo?.fotos?.[0] ? 'suave' : 'prim'}">${ICONES.camera} ${rascSalvo?.fotos?.[0] ? 'Nova foto' : 'Fotografar'}<input type="file" accept="image/*" capture="environment" hidden></label>
      <label class="btn">Da galeria<input type="file" accept="image/*" hidden></label></div>
    ${BOTAO_COLAR}
    <p class="mudo" id="cd-dica">${tipo === 'receita' ? 'Receita: a IA lê os ingredientes e quantidades; os que existem na TACO/Meus alimentos viram uma receita para você conferir.' : 'Cardápio: a IA lista os pratos e estima uma porção usual de cada; você marca o que comeu e ajusta os gramas.'}</p>`, {
    foco: false,
    fechar: revogarUrls,
  });
  mostrarCota(p, true);
  const DICAS = {
    cardapio: 'Cardápio: a IA lista os pratos e estima uma porção usual de cada; você marca o que comeu e ajusta os gramas.',
    receita: 'Receita: a IA lê os ingredientes e quantidades; os que existem na TACO/Meus alimentos viram uma receita para você conferir.',
  };
  const executarCardapio = async (blob, dataUrl) => {
    if (ocupado) return;
    ocupado = true;
    await salvarRascunhoMidia(db, {
      id: rascId,
      tipo: 'cardapio',
      titulo: tipo === 'receita' ? 'Foto de receita' : 'Foto de cardápio',
      fotos: [dataUrl],
      meta: { data, refId, tipoCardapio: tipo },
      erro: '',
    }).catch(() => {});
    if (!p.isConnected) return;
    const url = criarUrl(blob);
    p.onclick = null;
    await processar(p, () => estimarCardapio(blob, tipo), { url, data, refId, aoLancar, rascunhoId: rascId, receita: tipo === 'receita',
      origem: tipo === 'receita' ? 'Receita (IA)' : 'Cardápio (IA)', deNovo: () => folhaCardapioIA({ data, refId, aoLancar, aoDescartar, tipoIni: tipo, rascunhoId: rascId }) });
  };
  p.onclick = async (e) => {
    const b = e.target.closest('[data-tipo]');
    if (b) {
      tipo = b.dataset.tipo;
      $$('[data-tipo]', p).forEach((x) => x.setAttribute('aria-pressed', x === b));
      $('#cd-dica', p).textContent = DICAS[tipo];
      return;
    }
    if (e.target.closest('[data-retomar-cardapio]') && rascSalvo?.fotos?.[0] && !ocupado) {
      const btn = e.target.closest('[data-retomar-cardapio]');
      btn.disabled = true;
      try {
        const blob = await dataUrlParaBlob(rascSalvo.fotos[0]);
        await executarCardapio(blob, rascSalvo.fotos[0]);
      } catch {
        ocupado = false;
        btn.disabled = false;
        aviso('Não consegui abrir a foto salva.');
      }
      return;
    }
    if (e.target.closest('[data-descartar-cardapio]') && !ocupado) {
      if (!(await confirmar('Descartar esta foto salva?', { titulo: 'Descartar rascunho', ok: 'Descartar', perigo: true }))) return;
      revogarUrls();
      await removerRascunhoMidia(db, rascId).catch(() => {});
      fecharFolha();
      aviso('Rascunho descartado');
      aoDescartar?.();
    }
  };
  const processarArqCardapio = async (arq) => {
    if (!arq || ocupado) return;
    let blob, dataUrl;
    try { ({ blob, dataUrl } = await comprimirDataUrl(arq, { max: 896, qualidade: 0.68 })); } catch { return aviso('Não consegui ler essa imagem.'); }
    await executarCardapio(blob, dataUrl);
  };
  ligarBotaoCamera(p.querySelector('input[capture="environment"]')?.closest('label'), {
    titulo: 'Fotografar cardápio ou receita',
    aoCapturar: processarArqCardapio,
  });
  $$('input[type=file]', p).forEach((inp) => {
    inp.onchange = () => processarArqCardapio(inp.files[0]);
  });
  ligarColar(p);
  if (arquivo) entregarImagem(p, arquivo);
}

/** Itens revisados → receita nova (só os ligados a um alimento da base). Abre o editor de receitas. */
async function criarReceitaDe(sel, obs) {
  const ligados = sel.filter((x) => x.food && !String(x.food.id).startsWith('r-'));
  if (!ligados.length) return { erro: 'Escolha um alimento da TACO/Meus alimentos para ao menos um ingrediente (estimativas da IA não entram na receita).' };
  const rende = Number(String(obs || '').match(/(\d+)\s*(por[cç][oõ]es|pessoas|fatias|unidades)/i)?.[1]);
  const rec = await salvarReceita({
    nome: 'Receita (foto) ' + new Date().toLocaleDateString('pt-BR'),
    ingredientes: ligados.map((x) => ({ foodId: x.food.id, nome: x.food.nome, g: x.g,
      por100: Object.fromEntries(NUTRIENTES.map((k) => [k, x.food[k] ?? null])) })),
    porcoes: rende > 0 && rende <= 100 ? rende : 1, pesoFinal: null,
  });
  return { rec, fora: sel.length - ligados.length };
}

// ---------- Helpers visuais de rótulo (NOVA, alertas, ingredientes, micros estimados) ----------

const NOVA_META = {
  1: { rot: 'NOVA 1', desc: 'In natura ou minimamente processado', cls: 'nova-1' },
  2: { rot: 'NOVA 2', desc: 'Ingrediente culinário', cls: 'nova-2' },
  3: { rot: 'NOVA 3', desc: 'Processado', cls: 'nova-3' },
  4: { rot: 'NOVA 4', desc: 'Ultraprocessado', cls: 'nova-4' },
};

const EVIDENCIA_ROT = { forte: 'Evidência forte', moderada: 'Evidência moderada', fraca: 'Evidência fraca' };
const SLOTS_ROTULO = [
  { id: 'tabela', titulo: 'Tabela nutricional', sub: 'Principal — reta e sem reflexo', obrigatorio: true, icone: 'list-checks' },
  { id: 'frente', titulo: 'Frente / nome', sub: 'Opcional — preenche nome e marca', obrigatorio: false, icone: 'tag' },
  { id: 'ingredientes', titulo: 'Lista de ingredientes', sub: 'Opcional — NOVA, alertas e micros estimados', obrigatorio: false, icone: 'file-text' },
];
const CAMPOS_TAB_ROTULO = [
  ['kcal', 'Calorias (kcal)'], ['prot', 'Proteína (g)'], ['carb', 'Carboidrato (g)'],
  ['gord', 'Gordura (g)'], ['fibra', 'Fibra (g)'], ['sodio_mg', 'Sódio (mg)'],
];
const NOME_DESCARTE = {
  kcal: 'calorias', prot: 'proteína', carb: 'carboidrato', gord: 'gordura',
  fibra: 'fibra', sodio_mg: 'sódio', porcao_g: 'porção', soma_macros: 'soma de macros > 100 g',
  acucares_adicionados_g: 'açúcares adicionados', gord_trans_g: 'gordura trans', gord_sat_g: 'gordura saturada',
};
const fmtMicroEst = (v, un) => fmtNum(v >= 100 ? Math.round(v) : v >= 10 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100) + ' ' + un;

/** Selo colorido da classificação NOVA 1–4 (distinguindo NOVA 4 de boa composição vs. atenção vs. ruim). */
export function seloNovaHtml(nova, { compacto = false, food = null } = {}) {
  const g = typeof nova === 'object' ? Number(nova?.grupo) : Number(nova);
  const m = NOVA_META[g];
  if (!m) return '';
  if (g === 4) {
    const cl = classificarUltraprocessado(food || { nova }, food);
    const nivel = cl?.nivel || (typeof nova === 'object' ? nova?.qualidade : null) || 'ruim';
    const cls = nivel === 'bom' ? 'nova-4-bom' : nivel === 'moderado' ? 'nova-4-mod' : 'nova-4';
    const rotComp = nivel === 'bom' ? 'NOVA 4 · Boa comp.' : nivel === 'moderado' ? 'NOVA 4 · Atenção' : 'NOVA 4 · Ruim';
    const rotFull = cl?.rotulo || (nivel === 'bom' ? 'NOVA 4 · Boa composição' : nivel === 'moderado' ? 'NOVA 4 · Atenção' : 'Ultraprocessado ruim');
    const title = [rotFull, nova?.motivo || cl?.resumo || ''].filter(Boolean).join(': ');
    return `<span class="selo-nova ${cls}${compacto ? ' comp' : ''}" title="${esc(title)}">${esc(compacto ? rotComp : rotFull)}</span>`;
  }
  return `<span class="selo-nova ${m.cls}${compacto ? ' comp' : ''}" title="${esc(m.desc)}${nova?.motivo ? ': ' + esc(nova.motivo) : ''}">${m.rot}${compacto ? '' : ` · ${m.desc}`}</span>`;
}

/** Selo compacto de alertas (usado na busca e no cabeçalho de detalhe). */
export function badgeAlertasHtml(alertas) {
  if (!Array.isArray(alertas) || !alertas.length) return '';
  const n = alertas.length;
  const temAlto = alertas.some((a) => a.nivel === 'alto');
  return `<span class="selo-alerta${temAlto ? ' alto' : ''}" title="${n} ${n === 1 ? 'alerta' : 'alertas'}">${ic(temAlto ? 'triangle-alert' : 'lightbulb', 'p')} ${n}</span>`;
}

/** Bloco completo com NOVA, avaliação crítica, alertas, ingredientes, aditivos e micros estimados (separados). */
export function blocoRotuloHtml(food, { mostrarMicrosEst = true } = {}) {
  if (!food) return '';
  const nova = food.nova;
  const alertas = Array.isArray(food.alertas) ? food.alertas : [];
  const ingredientes = Array.isArray(food.ingredientes) ? food.ingredientes : [];
  const aditivos = Array.isArray(food.aditivos) ? food.aditivos : [];
  const avaliacao = String(food.avaliacao || '').trim();
  const est = mostrarMicrosEst && food.microsEstimados && typeof food.microsEstimados === 'object' ? food.microsEstimados : null;
  const estEntradas = est ? MICROS.filter(([k]) => est[k] != null && est[k] > 0) : [];
  const clUltra = classificarUltraprocessado(food, food);
  if (!nova && !alertas.length && !ingredientes.length && !aditivos.length && !avaliacao && !estEntradas.length) return '';
  return `<div class="rot-info">
    ${nova || avaliacao ? `<div class="rot-aval">
      ${nova ? `<div class="rot-nova-row">${seloNovaHtml(nova, { food })}</div>${nova.motivo ? `<p class="mudo rot-nova-motivo">${esc(nova.motivo)}</p>` : ''}${clUltra ? `<p class="mudo rot-nova-motivo">${esc(clUltra.resumo)}</p>` : ''}` : ''}
      ${avaliacao ? `<p class="rot-critica">${esc(avaliacao)}</p>` : ''}
    </div>` : ''}
    ${alertas.length ? `<div class="rot-sec"><h3 class="rot-sec-tit">Alertas baseados em evidência</h3>
      <ul class="rot-alertas">${alertas.map((a) => `<li class="rot-alerta nivel-${esc(a.nivel || 'moderado')}">
        <span class="rot-al-ico">${ic(a.nivel === 'info' ? 'lightbulb' : 'triangle-alert', 'p')}</span>
        <div class="rot-al-txt">
          <div class="rot-al-top"><b>${esc(a.titulo)}</b><span class="rot-ev ev-${esc(a.evidencia || 'moderada')}">${esc(EVIDENCIA_ROT[a.evidencia] || 'Evidência moderada')}</span></div>
          <p>${esc(a.motivo)}</p>
        </div></li>`).join('')}</ul></div>` : ''}
    ${ingredientes.length ? `<div class="rot-sec"><h3 class="rot-sec-tit">Ingredientes (${ingredientes.length})</h3>
      <p class="rot-ing-txt">${esc(ingredientes.join(', '))}</p></div>` : ''}
    ${aditivos.length ? `<div class="rot-sec"><h3 class="rot-sec-tit">Aditivos (${aditivos.length})</h3>
      <div class="rot-chips">${aditivos.map((a) => `<span class="rot-chip-aditivo">${esc(a.codigo ? `${a.codigo} · ` : '')}${esc(a.nome)}</span>`).join('')}</div></div>` : ''}
    ${estEntradas.length ? `<div class="rot-sec rot-micros-est">
      <div class="rot-est-head"><span class="micro-est-tag">${ic('sparkles', 'p')} Estimado por IA a partir dos ingredientes</span></div>
      <ul class="rot-est-grid num">${estEntradas.map(([k, nome, un]) => `<li><span>${esc(nome)}</span><b>${fmtMicroEst(est[k], un)}</b></li>`).join('')}</ul>
      <p class="mudo rot-est-nota">Valores aproximados por 100 g para nutrientes ausentes na tabela. Guardados em campo separado dos dados impressos.</p>
    </div>` : ''}
  </div>`;
}

const META_TIPO_RASC = {
  prato: { titulo: 'Foto do prato', icone: 'camera' },
  cardapio: { titulo: 'Cardápio ou receita', icone: 'utensils' },
  restaurante: { titulo: 'Cardápio de restaurante', icone: 'utensils-crossed' },
  exame: { titulo: 'Laudo de exame', icone: 'activity' },
  cupom: { titulo: 'Lista ou cupom', icone: 'receipt' },
  geladeira: { titulo: 'Foto da geladeira', icone: 'shopping-cart' },
};

/** Card compacto (com miniatura real, status e botão descartar) para rascunho de rótulo. */
export function bannerRascunhoRotuloHtml(raw) {
  if (!rascunhoTemConteudo(raw)) return '';
  const r = normalizarRascunhoRotulo(raw);
  const thumb = r.fotos.tabela || r.fotos.frente || r.fotos.ingredientes || '';
  const nFotos = Object.values(r.fotos).filter(Boolean).length;
  const sub = r.etapa === 'revisao'
    ? (r.campos?.nome ? `${esc(r.campos.nome)} · pronto para revisar` : 'Revisão pendente · salvo na nuvem')
    : r.erro
      ? 'Falha na IA · toque para reenviar'
      : (nFotos ? `${nFotos} ${nFotos === 1 ? 'foto' : 'fotos'} · salvo na nuvem` : 'Rascunho salvo');
  const cta = r.erro && r.etapa !== 'revisao' ? 'Reenviar' : 'Continuar';
  return `<div class="draft-card rot-draft-banner">
    <button type="button" class="draft-card-main" data-continuar-rotulo>
      <span class="draft-thumb${thumb ? '' : ' ico'}">${thumb ? `<img src="${esc(thumb)}" alt="" loading="lazy" decoding="async">` : ic('file-text', 'p')}</span>
      <span class="draft-body"><b>Continuar rótulo</b><small>${sub}</small></span>
      <span class="draft-cta">${cta}</span>
    </button>
    <button type="button" class="draft-del" data-descartar-rotulo aria-label="Descartar rascunho de rótulo">${ic('x', 'p')}</button>
  </div>`;
}

/** Lista unificada de cards de rascunhos salvos (rótulo + qualquer imagem pendente da IA). */
export function bannersRascunhosIAHtml(rascRotulo, rascMidias) {
  const rotHtml = bannerRascunhoRotuloHtml(rascRotulo);
  const itens = Array.isArray(rascMidias?.itens) ? rascMidias.itens : [];
  const midHtml = itens.map((it) => {
    const meta = META_TIPO_RASC[it.tipo] || META_TIPO_RASC.prato;
    const tit = it.titulo || meta.titulo;
    const thumb = it.fotos?.[0] || '';
    const nFotos = it.fotos?.length || 0;
    const sub = it.erro
      ? 'Falha na IA · toque para reenviar'
      : `${nFotos} ${nFotos === 1 ? 'foto' : 'fotos'} · salvo na nuvem`;
    const cta = it.erro ? 'Reenviar' : 'Continuar';
    return `<div class="draft-card">
      <button type="button" class="draft-card-main" data-continuar-midia="${esc(it.id)}">
        <span class="draft-thumb${thumb ? '' : ' ico'}">${thumb ? `<img src="${esc(thumb)}" alt="" loading="lazy" decoding="async">` : ic(meta.icone, 'p')}</span>
        <span class="draft-body"><b>${esc(tit)}</b><small>${esc(sub)}</small></span>
        <span class="draft-cta">${cta}</span>
      </button>
      <button type="button" class="draft-del" data-descartar-midia="${esc(it.id)}" aria-label="Descartar ${esc(tit)}">${ic('x', 'p')}</button>
    </div>`;
  }).join('');
  if (!rotHtml && !midHtml) return '';
  return `<div class="draft-stack">${rotHtml}${midHtml}</div>`;
}

/** Reabre o fluxo exato para um rascunho salvo em `kv/rascMidia:<id>`. */
export async function retomarRascunhoMidia(id, { aoLancar, aoDescartar } = {}) {
  const lista = await lerRascunhosMidia(db).catch(() => ({ itens: [] }));
  const item = lista.itens.find((x) => x.id === id);
  if (!item) return aviso('Este rascunho já foi concluído ou descartado.');
  if (item.tipo === 'prato') return folhaFotoIA({ rascunhoId: item.id, aoLancar, aoDescartar });
  if (item.tipo === 'cardapio') return folhaCardapioIA({ rascunhoId: item.id, aoLancar, aoDescartar });
  if (item.tipo === 'restaurante') {
    const m = await import('./restaurante.js');
    return m.folhaRestaurante({ rascunhoId: item.id, aoLancar, aoDescartar });
  }
  if (item.tipo === 'exame') {
    location.hash = `#corpo?aba=exames&exameRasc=${encodeURIComponent(item.id)}`;
    return;
  }
  location.hash = `#nutri?aba=despensa&rascMidia=${encodeURIComponent(item.id)}`;
}

// ---------- Fluxo "Ler rótulo" (até 3 fotos + rascunho em kv + revisão completa) ----------

function extrairCamposResultado(res, codigo = '') {
  const f = res?.food || {};
  const p = f.porcoes?.[0];
  return {
    nome: f.nome || '',
    marca: f.marca || '',
    porcao_g: p?.g != null ? fmtNum(p.g) : '',
    porcao_desc: p?.nome || '',
    codigo: codigo || f.codigo || '',
    kcal: f.kcal != null ? fmtNum(f.kcal) : '',
    prot: f.prot != null ? fmtNum(f.prot) : '',
    carb: f.carb != null ? fmtNum(f.carb) : '',
    gord: f.gord != null ? fmtNum(f.gord) : '',
    fibra: f.fibra != null ? fmtNum(f.fibra) : '',
    sodio_mg: f.sodio_mg != null ? fmtNum(f.sodio_mg) : '',
    ingredientesTxt: Array.isArray(res?.ingredientes) ? res.ingredientes.join(', ') : '',
  };
}

export const ID_FOLHA_ROTULO = 'folha-rotulo';

/** Rótulo com até 3 fotos (tabela principal + frente e ingredientes opcionais), rascunho em kv e revisão NOVA/alertas. */
export async function folhaRotulo({ aoSalvar, arquivo = null, codigo = '', continuar = false } = {}) {
  const temMotor = !!(await motorIA({ comImagem: true }));

  const salvo = await lerRascunhoRotulo(db).catch(() => null);
  const temSalvo = !!(salvo && rascunhoTemConteudo(salvo));

  let rascunho = (continuar && temSalvo)
    ? normalizarRascunhoRotulo(salvo)
    : normalizarRascunhoRotulo({ codigo, etapa: 'captura', fotos: {}, campos: null, resultado: null, incluirMicrosEst: true });
  let mostrarBannerSalvo = temSalvo && !continuar && !arquivo;
  let timerSave = null;
  let confirmado = false;
  let analisando = false;
  let erroCaptura = rascunho.erro || '';
  let jsonExternoTxt = '';
  let ctrlEq = null;
  let eqSelecionado = null;
  let eqIgnoradoManual = false;
  let ponteEstado = { ok: false, checando: !!lerPonte().url, motores: [] };
  let motorEscolha = (() => {
    const pt = lerPonte();
    if (pt.url && pt.modo !== 'gemini') return pt.motor === 'claude' ? 'claude' : 'agy';
    return 'gemini';
  })();
  let modeloEscolha = lerPonte().modelo || 'rapido';
  let analiseSeq = 0;
  let ctrlAnalise = null;

  const checarPonte = async (forcar = false) => {
    if (!lerPonte().url) { ponteEstado = { ok: false, checando: false, motores: [] }; return; }
    ponteEstado = { ...ponteEstado, checando: true };
    const res = await verificarPonteRapido({ forcar });
    ponteEstado = { ok: !!res.ok, checando: false, motores: res.motores || [], pausados: res.pausados };
    if (ponteEstado.ok && lerPonte().modo !== 'gemini' && motorEscolha === 'gemini') {
      motorEscolha = lerPonte().motor === 'claude' ? 'claude' : 'agy';
    }
    if (motorEscolha !== 'gemini') motorEscolha = motorPonteEfetivo(motorEscolha, ponteEstado);
    if (!analisando && !modoExterno && rascunho.etapa === 'captura' && p.isConnected) desenhar();
  };
  if (lerPonte().url) setTimeout(() => { if (p.isConnected) checarPonte(true); }, 0);

  const htmlSeletorMotor = () => {
    const pt = lerPonte();
    if (!pt.url) return '';
    const ok = ponteEstado.ok;
    const dotCls = ok ? ' on' : '';
    const stTxt = ponteEstado.checando
      ? 'Verificando Tailscale…'
      : ok
        ? (ponteEstado.pausados?.agy ? 'Tailscale conectado · Antigravity pausado, usando o Claude' : 'Tailscale conectado (padrão)')
        : 'Tailscale offline — usando servidor Gemini';
    const opcoesModelo = motorEscolha === 'claude'
      ? [['rapido', 'Haiku (rápido · padrão)'], ['analitico', 'Sonnet (mais analítico)']]
      : [['rapido', 'Helium baixo (rápido · padrão)'], ['equilibrado', 'Helium médio (equilibrado)'], ['analitico', 'Neon (mais analítico)']];
    return `<div class="rot-motor-box">
      <div class="rot-motor-st">
        <span class="rot-motor-st-esq"><i class="rot-motor-dot${dotCls}" aria-hidden="true"></i><span>${stTxt}</span></span>
        ${!ok && !ponteEstado.checando ? '<button type="button" class="btn texto peq" data-rechecar-ponte style="min-height:32px;padding:0 6px">Reconectar</button>' : ''}
      </div>
      ${ok ? `<div class="rot-motor-grid">
        <select name="rotMotor" aria-label="Motor de IA">
          <option value="agy" ${motorEscolha === 'agy' ? 'selected' : ''} ${ponteEstado.pausados?.agy ? 'disabled' : ''}>Antigravity (${ponteEstado.pausados?.agy ? 'pausado' : 'Tailscale'})</option>
          <option value="claude" ${motorEscolha === 'claude' ? 'selected' : ''}>Claude Code (Tailscale)</option>
          <option value="gemini" ${motorEscolha === 'gemini' ? 'selected' : ''}>Gemini (servidor)</option>
        </select>
        ${motorEscolha !== 'gemini' ? `<select name="rotModelo" aria-label="Modelo">
          ${opcoesModelo.map(([v, r]) => `<option value="${v}" ${modeloEscolha === v || (motorEscolha === 'claude' && modeloEscolha === 'equilibrado' && v === 'analitico') ? 'selected' : ''}>${r}</option>`).join('')}
        </select>` : ''}
      </div>` : ''}
    </div>`;
  };

  const rotuloMotorAtivo = () => {
    if (!ponteEstado.ok || motorEscolha === 'gemini') return 'servidor Gemini';
    if (motorEscolha === 'claude') return `Tailscale (Claude · ${modeloEscolha === 'rapido' ? 'Haiku' : 'Sonnet'})`;
    const m = modeloEscolha === 'analitico' ? 'Neon' : modeloEscolha === 'equilibrado' ? 'Helium médio' : 'Helium rápido';
    return `Tailscale (Antigravity · ${m})`;
  };

  const persistirAgora = async () => {
    clearTimeout(timerSave);
    timerSave = null;
    try { await salvarRascunhoRotulo(db, rascunho); }
    catch { aviso('Não consegui guardar o rascunho local (memória cheia).'); }
  };
  const agendarPersistencia = () => {
    clearTimeout(timerSave);
    timerSave = setTimeout(() => { persistirAgora(); }, 180);
  };

  const onHide = () => { if (timerSave) persistirAgora(); };
  window.addEventListener('pagehide', onHide);

  const p = abrirFolha('Ler rótulo', '', {
    id: ID_FOLHA_ROTULO,
    foco: false,
    fechar: () => {
      analiseSeq++;
      analisando = false;
      window.removeEventListener('pagehide', onHide);
      clearTimeout(timerEq);
      limparFolhaAberta();
      if (timerSave) persistirAgora();
    },
  });
  // Como corpoHtml inicia vazio, marca explicitamente para reabrir após recarga
  marcarFolhaAberta({
    id: ID_FOLHA_ROTULO,
    rota: typeof location !== 'undefined' ? (location.hash || location.pathname) : '#adicionar',
    titulo: 'Ler rótulo',
  });

  const nFotos = () => Object.values(rascunho.fotos).filter(Boolean).length;

  const processarArquivoSlot = async (slotId, arq) => {
    if (!arq) return;
    erroCaptura = '';
    try {
      const { dataUrl } = await comprimirDataUrl(arq);
      rascunho.fotos[slotId] = dataUrl;
      rascunho.erro = '';
      mostrarBannerSalvo = false;
      await persistirAgora();
      vibrar(8);
      desenhar();
    } catch {
      aviso('Não consegui ler essa imagem.');
    }
  };

  const slotVazioPreferido = () => {
    if (!rascunho.fotos.tabela) return 'tabela';
    if (!rascunho.fotos.frente) return 'frente';
    if (!rascunho.fotos.ingredientes) return 'ingredientes';
    return 'tabela';
  };

  const htmlCaptura = () => {
    const qtd = nFotos();
    const semTabela = qtd > 0 && !rascunho.fotos.tabela;
    return `
      ${mostrarBannerSalvo ? `<div class="nota rot-draft-inline">
        <div><b>Rascunho salvo encontrado</b><small class="mudo">Toque para retomar fotos e campos anteriores.</small></div>
        <div class="rot-draft-inline-acoes">
          <button type="button" class="btn peq prim" data-retomar-salvo>Continuar rótulo</button>
          <button type="button" class="btn peq texto" data-novo-rascunho>Novo</button>
        </div>
      </div>` : ''}
      ${rascunho.codigo ? `<p class="nota">${ic('tag', 'p')} Código ${esc(rascunho.codigo)} vinculado a este rótulo.
        <button type="button" class="btn texto peq" data-digitar style="min-height:32px;padding:0 6px">Digitar manualmente</button></p>` : ''}
      <p class="mudo rot-sub">Envie até 3 fotos em qualquer ordem. Todas vão juntas em uma só análise. Cada foto e campo ficam salvos em rascunho.</p>
      <div class="rot-slots" role="list">
        ${SLOTS_ROTULO.map((s) => {
          const src = rascunho.fotos[s.id];
          return `<div class="rot-slot${src ? ' preenchido' : ''}${s.obrigatorio ? ' principal' : ''}" role="listitem" data-slot="${s.id}">
            ${src ? `<img class="rot-thumb" src="${esc(src)}" alt="Miniatura: ${esc(s.titulo)}" decoding="async">`
              : `<div class="rot-slot-ico" aria-hidden="true">${ic(s.icone)}</div>`}
            <div class="rot-slot-body">
              <div class="rot-slot-head"><b>${esc(s.titulo)}</b>
                <span class="rot-tag${s.obrigatorio ? ' princ' : ''}">${s.obrigatorio ? 'Principal' : 'Opcional'}</span></div>
              <small class="mudo">${esc(s.sub)}</small>
              <div class="rot-slot-acoes">
                <label class="btn peq${src ? '' : ' suave'}">${ICONES.camera} ${src ? 'Trocar foto' : 'Tirar foto'}
                  <input type="file" accept="image/*" capture="environment" data-arq-slot="${s.id}" hidden></label>
                <label class="btn peq">Galeria
                  <input type="file" accept="image/*" data-arq-slot="${s.id}" hidden></label>
                ${src ? `<button type="button" class="ico rot-rem" data-rem-slot="${s.id}" aria-label="Remover ${esc(s.titulo)}">${ic('trash-2', 'p')}</button>` : ''}
              </div>
            </div>
          </div>`;
        }).join('')}
      </div>
      ${navigator.clipboard?.read ? `<button type="button" class="btn texto bloco" data-colar-rotulo>${ic('clipboard-paste')} Colar imagem copiada</button>` : ''}
      <label class="campo" style="margin-top:8px"><span>Observação opcional para a IA</span>
        <input type="text" name="dicaRotulo" maxlength="140" value="${esc(rascunho.dica)}" placeholder="ex.: embalagem de 1 kg, porção de 2 fatias"></label>
      ${semTabela ? `<p class="nota alerta">${ic('triangle-alert', 'p')} A tabela nutricional não foi adicionada. A IA vai identificar nome, ingredientes e NOVA, mas pode faltar kcal/macros.</p>` : ''}
      ${erroCaptura ? `<p class="erro">${esc(erroCaptura)}</p>` : ''}
      ${htmlSeletorMotor()}
      <button type="button" class="btn prim bloco" data-analisar ${qtd ? '' : 'disabled'}>
        ${qtd ? `Analisar rótulo (${qtd} ${qtd === 1 ? 'foto' : 'fotos'})` : 'Adicione ao menos 1 foto'}
      </button>
      <button type="button" class="btn ${erroCaptura ? 'suave' : 'texto'} bloco" data-rotulo-externo style="margin-top:6px">
        ${ic('sparkles', 'p')} Usar no app Gemini / Claude (sem limite)
      </button>
      ${rascunho.resultado ? `<button type="button" class="btn bloco" data-ir-revisao style="margin-top:8px">Voltar para revisão salva</button>` : ''}
      ${qtd ? `<button type="button" class="btn texto perigo bloco" data-descartar style="margin-top:4px">Descartar rascunho</button>` : ''}`;
  };

  let modoExterno = !temMotor;
  const htmlExterno = () => `
    <p class="mudo" style="margin-top:0">${temMotor ? 'Sem cota ou instável?' : 'IA do app não configurada neste aparelho.'} Copie o prompt, envie as fotos direto no app do <b>Gemini</b> ou <b>Claude</b> (seu plano Pro) e cole a resposta JSON aqui.</p>
    <button type="button" class="btn prim bloco" data-ext-copiar>${ic('copy', 'p')} Copiar prompt</button>
    <div class="ext-rot-links">
      <a class="btn suave" href="https://gemini.google.com/app" target="_blank" rel="noopener">Abrir Gemini</a>
      <a class="btn suave" href="https://claude.ai/new" target="_blank" rel="noopener">Abrir Claude</a>
    </div>
    <label class="campo" style="margin-top:8px"><span>Cole a resposta JSON aqui</span>
      <textarea id="ext-rot-json" class="ext-rot-ta" placeholder='{"nome":"...","porcao_g":50,"kcal":120,...}'>${esc(jsonExternoTxt)}</textarea>
    </label>
    ${erroCaptura ? `<p class="erro">${esc(erroCaptura)}</p>` : ''}
    <button type="button" class="btn prim bloco" data-ext-aplicar>${ic('check', 'p')} Colar e preencher</button>
    ${temMotor ? '<button type="button" class="btn texto bloco" data-ext-voltar style="margin-top:4px">Voltar para as fotos</button>' : ''}`;

  const htmlCarregando = () => `
    <div class="rot-loading" role="status" aria-live="polite">
      <div class="rot-loading-thumbs">${SLOTS_ROTULO.filter((s) => rascunho.fotos[s.id]).map((s) =>
        `<img src="${esc(rascunho.fotos[s.id])}" alt="${esc(s.titulo)}" decoding="async">`).join('')}</div>
      <div class="esqueleto"><i></i><i class="medio"></i><i></i></div>
      <p class="mudo" style="text-align:center;margin:6px 0 8px">Analisando ${nFotos()} ${nFotos() === 1 ? 'foto' : 'fotos'} via <b>${esc(rotuloMotorAtivo())}</b>…</p>
      <div class="grade2">
        <button type="button" class="btn peq suave" data-cancelar-analise>Cancelar</button>
        ${ponteEstado.ok && motorEscolha !== 'gemini' ? '<button type="button" class="btn peq" data-usar-gemini-agora>Usar Gemini</button>' : '<button type="button" class="btn peq" data-rotulo-externo-carreg>App Gemini/Claude</button>'}
      </div>
    </div>`;

  const htmlRevisao = () => {
    const res = rascunho.resultado || {};
    const c = rascunho.campos || extrairCamposResultado(res, rascunho.codigo);
    rascunho.campos = c;
    const desc = Array.isArray(res.descartados) ? res.descartados : [];
    const descTxt = desc.map((k) => NOME_DESCARTE[k] || k.replace(/^micro_/, 'micro ')).join(', ');
    const est = res.microsEstimados && typeof res.microsEstimados === 'object' ? res.microsEstimados : null;
    const estEntradas = est ? MICROS.filter(([k]) => est[k] != null && est[k] > 0) : [];
    const alertas = Array.isArray(res.alertas) ? res.alertas : [];
    const aditivos = Array.isArray(res.aditivos) ? res.aditivos : [];
    return `<form id="form-rotulo-rev" novalidate class="rot-rev">
      ${desc.length ? `<p class="nota alerta">${ic('triangle-alert', 'p')} Alguns valores improváveis foram rejeitados na validação: ${esc(descTxt)}. Confira e preencha manualmente.</p>` : ''}
      ${res.obs ? `<p class="mudo rot-rev-obs">${esc(res.obs)}</p>` : ''}

      <div class="rot-aval">
        ${res.nova ? (() => {
          const clU = classificarUltraprocessado(res.food, res.food);
          return `<div class="rot-nova-row">${seloNovaHtml(res.nova, { food: res.food })}</div>${res.nova.motivo ? `<p class="mudo rot-nova-motivo">${esc(res.nova.motivo)}</p>` : ''}${clU ? `<p class="mudo rot-nova-motivo">${esc(clU.resumo)}</p>` : ''}`;
        })()
          : '<p class="mudo" style="margin:0">Classificação NOVA indisponível (envie foto dos ingredientes para classificar).</p>'}
        ${res.avaliacao ? `<p class="rot-critica">${esc(res.avaliacao)}</p>` : ''}
      </div>

      ${alertas.length ? `<div class="rot-sec"><h3 class="rot-sec-tit">Alertas baseados em evidência</h3>
        <ul class="rot-alertas">${alertas.map((a) => `<li class="rot-alerta nivel-${esc(a.nivel || 'moderado')}">
          <span class="rot-al-ico">${ic(a.nivel === 'info' ? 'lightbulb' : 'triangle-alert', 'p')}</span>
          <div class="rot-al-txt">
            <div class="rot-al-top"><b>${esc(a.titulo)}</b><span class="rot-ev ev-${esc(a.evidencia || 'moderada')}">${esc(EVIDENCIA_ROT[a.evidencia] || 'Evidência moderada')}</span></div>
            <p>${esc(a.motivo)}</p>
          </div></li>`).join('')}</ul></div>` : ''}

      <div class="rot-sec">
        <h3 class="rot-sec-tit">Produto e tabela nutricional (por 100 g)</h3>
        <label class="campo"><span>Nome do produto</span><input type="text" name="nome" maxlength="80" value="${esc(c.nome)}" placeholder="ex.: Iogurte natural integral"></label>
        <label class="campo"><span>Marca (opcional)</span><input type="text" name="marca" maxlength="50" value="${esc(c.marca)}" placeholder="ex.: Fazenda"></label>
        <p class="mudo rot-impresso-nota">${ic('circle-check', 'p')} Somente valores impressos na tabela nutricional (em 100 g). Campos ausentes ficam vazios.</p>
        <div class="grade2">${CAMPOS_TAB_ROTULO.map(([k, r]) => `<label class="campo"><span>${r}</span>
          <input type="text" inputmode="decimal" name="${k}" value="${esc(c[k])}" placeholder="—"></label>`).join('')}</div>
        <div class="grade2">
          <label class="campo"><span>Porção (descrição)</span><input type="text" name="porcao_desc" maxlength="30" value="${esc(c.porcao_desc)}" placeholder="ex.: 2 fatias"></label>
          <label class="campo"><span>Porção (g ou mL)</span><input type="text" inputmode="decimal" name="porcao_g" value="${esc(c.porcao_g)}" placeholder="—"></label>
        </div>
        <label class="campo"><span>Código de barras (opcional)</span><input type="text" inputmode="numeric" name="codigo" value="${esc(c.codigo)}"></label>
      </div>

      <div class="rot-sec">
        <h3 class="rot-sec-tit">Ingredientes e aditivos</h3>
        <label class="campo"><span>Lista de ingredientes (separados por vírgula)</span>
          <textarea name="ingredientesTxt" rows="3" placeholder="Ex.: leite integral, fermento lácteo">${esc(c.ingredientesTxt)}</textarea></label>
        ${aditivos.length ? `<div class="rot-chips">${aditivos.map((a) => `<span class="rot-chip-aditivo">${esc(a.codigo ? `${a.codigo} · ` : '')}${esc(a.nome)}</span>`).join('')}</div>` : ''}
      </div>

      <div class="rot-sec" id="rot-eq-slot"></div>

      ${estEntradas.length ? `<div class="rot-sec rot-micros-est">
        <div class="rot-est-head">
          <span class="micro-est-tag">${ic('sparkles', 'p')} Estimado por IA a partir dos ingredientes</span>
        </div>
        <ul class="rot-est-grid num">${estEntradas.map(([k, nome, un]) => `<li><span>${esc(nome)}</span><b>${fmtMicroEst(est[k], un)}</b></li>`).join('')}</ul>
        <label class="linha-chave" style="margin-top:8px"><span>Guardar estimativas em campo separado<small>Não se misturam com os valores impressos</small></span>
          <span class="chave"><input type="checkbox" name="incluirMicrosEst" ${rascunho.incluirMicrosEst ? 'checked' : ''}><i></i></span></label>
      </div>` : ''}

      <p class="nota alerta" id="rot-av" hidden></p>
      <p class="erro" id="rot-erro"></p>
      <div class="rot-rev-acoes">
        <button type="submit" class="btn prim bloco">Salvar em Meus alimentos</button>
        <div class="grade2">
          <button type="button" class="btn" data-voltar-fotos>${ic('chevron-left', 'p')} Fotos</button>
          <button type="button" class="btn perigo" data-descartar>Descartar</button>
        </div>
      </div>
    </form>`;
  };

  const desenhar = () => {
    const tit = modoExterno ? 'Rótulo via Gemini / Claude' : rascunho.etapa === 'revisao' ? 'Revisar rótulo' : 'Ler rótulo';
    p.querySelector('h2').textContent = tit;
    let body = p.querySelector('.rot-body');
    if (!body) {
      body = document.createElement('div');
      body.className = 'rot-body';
      p.appendChild(body);
    }
    body.innerHTML = analisando ? htmlCarregando() : modoExterno ? htmlExterno() : rascunho.etapa === 'revisao' ? htmlRevisao() : htmlCaptura();
    if (!analisando && !modoExterno && rascunho.etapa === 'captura') {
      mostrarCota(p, true);
      body.querySelectorAll('input[capture="environment"][data-arq-slot]').forEach((inp) => {
        const slotId = inp.dataset.arqSlot;
        const slotInfo = SLOTS_ROTULO.find((s) => s.id === slotId);
        ligarBotaoCamera(inp.closest('label'), {
          titulo: slotInfo ? slotInfo.titulo : 'Foto do rótulo',
          aoCapturar: (blob) => processarArquivoSlot(slotId, blob),
        });
      });
    } else p.querySelector('.ia-cota')?.remove();
    if (!analisando && rascunho.etapa === 'revisao') {
      const slot = body.querySelector('#rot-eq-slot');
      if (slot) {
        const c = rascunho.campos || {};
        const numCampo = (k) => { const t = String(c[k] ?? '').trim(); return t === '' ? null : lerNumero(t); };
        const prod = {
          nome: c.nome || '',
          marca: c.marca || '',
          ingredientes: String(c.ingredientesTxt || '').split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean),
          kcal: numCampo('kcal'), prot: numCampo('prot'), carb: numCampo('carb'), gord: numCampo('gord'),
        };
        carregarBase().then((base) => {
          if (!slot.isConnected) return;
          ctrlEq = montarSeletorEquivalente(slot, {
            produto: prod,
            base,
            eqInicial: eqIgnoradoManual ? { ignorado: true } : eqSelecionado,
            preselecionar: !eqSelecionado && !eqIgnoradoManual,
            aoMudar: (reg) => {
              eqSelecionado = reg;
              eqIgnoradoManual = !reg;
            },
          });
          eqSelecionado = ctrlEq.getRegistro();
        }).catch(() => {});
      }
    }
  };

  const analisar = async ({ forcarGemini = false } = {}) => {
    const entradasSlots = SLOTS_ROTULO.filter((s) => rascunho.fotos[s.id]);
    if (!entradasSlots.length) return;
    const minha = ++analiseSeq;
    let usarPonte = !forcarGemini && ponteEstado.ok && motorEscolha !== 'gemini';
    if (!forcarGemini && !ponteEstado.ok && ponteEstado.checando && motorEscolha !== 'gemini' && lerPonte().url) {
      const hp = await verificarPonteRapido();
      if (minha !== analiseSeq || !p.isConnected) return;
      ponteEstado = { ok: !!hp.ok, checando: false, motores: hp.motores || [], pausados: hp.pausados };
      usarPonte = ponteEstado.ok;
      motorEscolha = motorPonteEfetivo(motorEscolha, ponteEstado);
    }
    analisando = true;
    erroCaptura = '';
    if (forcarGemini) motorEscolha = 'gemini';
    ctrlAnalise?.abort(); // a análise anterior na ponte não é mais esperada
    ctrlAnalise = new AbortController();
    desenhar();
    try {
      const entradas = await Promise.all(entradasSlots.map(async (s) => ({ tipo: s.id, blob: await dataUrlParaBlob(rascunho.fotos[s.id]) })));
      const res = await lerRotulo(entradas, {
        dica: rascunho.dica,
        motorForcado: usarPonte ? 'ponte' : 'gemini',
        ponteMotor: usarPonte ? motorEscolha : null,
        ponteModelo: usarPonte ? modeloEscolha : null,
        sinal: ctrlAnalise.signal,
      });
      if (minha !== analiseSeq || !p.isConnected) return;
      rascunho.resultado = res;
      rascunho.campos = extrairCamposResultado(res, rascunho.codigo);
      rascunho.etapa = 'revisao';
      rascunho.erro = '';
      rascunho.incluirMicrosEst = !!res.microsEstimados;
      await persistirAgora();
      vibrar(12);
    } catch (e) {
      if (minha !== analiseSeq || !p.isConnected) return;
      erroCaptura = e?.message || 'Não consegui analisar as fotos agora. Suas fotos continuam salvas na nuvem.';
      rascunho.erro = erroCaptura;
      await persistirAgora();
    } finally {
      if (minha === analiseSeq && p.isConnected) {
        analisando = false;
        desenhar();
      }
    }
  };

  const lerFormRevisao = (form) => {
    const campos = {};
    for (const nome of ['nome', 'marca', 'porcao_desc', 'porcao_g', 'codigo', 'ingredientesTxt', ...CAMPOS_TAB_ROTULO.map(([k]) => k)]) {
      campos[nome] = form[nome]?.value ?? '';
    }
    rascunho.campos = campos;
    if (form.incluirMicrosEst) rascunho.incluirMicrosEst = form.incluirMicrosEst.checked;
    return campos;
  };

  let timerEq = null;
  const atualizarEqDeCampos = (c) => {
    if (!ctrlEq) return;
    clearTimeout(timerEq);
    timerEq = setTimeout(() => {
      const n = (k) => { const t = String(c[k] ?? '').trim(); return t === '' ? null : lerNumero(t); };
      ctrlEq?.atualizarProduto({
        nome: c.nome || '',
        marca: c.marca || '',
        ingredientes: String(c.ingredientesTxt || '').split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean),
        kcal: n('kcal'), prot: n('prot'), carb: n('carb'), gord: n('gord'),
      });
      eqSelecionado = ctrlEq?.getRegistro() || null;
    }, 350);
  };

  p.addEventListener('change', (e) => {
    const inp = e.target.closest('input[data-arq-slot]');
    if (inp) {
      const arq = inp.files?.[0];
      inp.value = '';
      processarArquivoSlot(inp.dataset.arqSlot, arq);
      return;
    }
    if (e.target.name === 'rotMotor') {
      motorEscolha = e.target.value;
      if (motorEscolha === 'agy' || motorEscolha === 'claude') salvarPonte({ motor: motorEscolha });
      desenhar();
      return;
    }
    if (e.target.name === 'rotModelo') {
      modeloEscolha = e.target.value;
      salvarPonte({ modelo: modeloEscolha });
      return;
    }
    if (e.target.closest('#form-rotulo-rev')) {
      confirmado = false;
      p.querySelector('#rot-av')?.setAttribute('hidden', '');
      lerFormRevisao(e.target.closest('#form-rotulo-rev'));
      persistirAgora();
    }
  });

  p.addEventListener('input', (e) => {
    if (e.target.name === 'dicaRotulo') {
      rascunho.dica = e.target.value;
      agendarPersistencia();
      return;
    }
    const form = e.target.closest('#form-rotulo-rev');
    if (form && !e.target.closest('[data-eq-busca]')) {
      confirmado = false;
      p.querySelector('#rot-av')?.setAttribute('hidden', '');
      const c = lerFormRevisao(form);
      atualizarEqDeCampos(c);
      agendarPersistencia();
    }
  });

  p.addEventListener('click', async (e) => {
    const rem = e.target.closest('[data-rem-slot]');
    if (rem) {
      rascunho.fotos[rem.dataset.remSlot] = null;
      rascunho.erro = '';
      await persistirAgora();
      desenhar();
      return;
    }
    if (e.target.closest('[data-retomar-salvo]') && salvo) {
      rascunho = normalizarRascunhoRotulo(salvo);
      erroCaptura = rascunho.erro || '';
      mostrarBannerSalvo = false;
      desenhar();
      return;
    }
    if (e.target.closest('[data-novo-rascunho]')) {
      mostrarBannerSalvo = false;
      rascunho = normalizarRascunhoRotulo({ codigo, etapa: 'captura', fotos: {}, campos: null, resultado: null, incluirMicrosEst: true });
      await limparRascunhoRotulo(db).catch(() => {});
      desenhar();
      return;
    }
    if (e.target.closest('[data-colar-rotulo]')) {
      try {
        for (const item of await navigator.clipboard.read()) {
          const tipo = item.types.find((t) => t.startsWith('image/'));
          if (tipo) return processarArquivoSlot(slotVazioPreferido(), new File([await item.getType(tipo)], 'colada', { type: tipo }));
        }
        aviso('Não há imagem copiada.');
      } catch { aviso('Não consegui ler a área de transferência. Permita o acesso ou use a Galeria.'); }
      return;
    }
    if (e.target.closest('[data-analisar]')) return analisar();
    if (e.target.closest('[data-rechecar-ponte]')) { checarPonte(true); return desenhar(); }
    if (e.target.closest('[data-cancelar-analise]')) { analiseSeq++; analisando = false; desenhar(); return; }
    if (e.target.closest('[data-usar-gemini-agora]')) return analisar({ forcarGemini: true });
    if (e.target.closest('[data-rotulo-externo-carreg]')) { analiseSeq++; analisando = false; erroCaptura = ''; modoExterno = true; desenhar(); return; }
    if (e.target.closest('[data-rotulo-externo]')) { erroCaptura = ''; modoExterno = true; desenhar(); return; }
    if (e.target.closest('[data-ext-voltar]')) { erroCaptura = ''; modoExterno = false; desenhar(); return; }
    if (e.target.closest('[data-ext-copiar]')) {
      try {
        await navigator.clipboard.writeText(promptExternoRotulo(rascunho.dica));
        aviso('Prompt copiado! Cole no Gemini ou Claude com as fotos.');
      } catch {
        aviso('Não consegui copiar automaticamente.');
      }
      return;
    }
    if (e.target.closest('[data-ext-aplicar]')) {
      const ta = p.querySelector('#ext-rot-json');
      let txt = ta?.value?.trim() || '';
      if (!txt && navigator.clipboard?.readText) {
        try { txt = (await navigator.clipboard.readText()).trim(); if (ta) ta.value = txt; } catch {}
      }
      jsonExternoTxt = txt;
      try {
        const bruto = parsearJsonExterno(txt);
        const res = normalizarRotuloMulti(bruto);
        rascunho.resultado = res;
        rascunho.campos = extrairCamposResultado(res, rascunho.codigo);
        rascunho.etapa = 'revisao';
        rascunho.incluirMicrosEst = !!res.microsEstimados;
        modoExterno = false;
        jsonExternoTxt = '';
        erroCaptura = '';
        await persistirAgora();
        vibrar(12);
        desenhar();
      } catch (err) {
        erroCaptura = err?.message || 'Não consegui interpretar o JSON colado.';
        desenhar();
      }
      return;
    }
    if (e.target.closest('[data-ir-revisao]') && rascunho.resultado) {
      rascunho.etapa = 'revisao';
      await persistirAgora();
      desenhar();
      return;
    }
    if (e.target.closest('[data-voltar-fotos]')) {
      rascunho.etapa = 'captura';
      await persistirAgora();
      desenhar();
      return;
    }
    if (e.target.closest('[data-descartar]')) {
      if (!(await confirmar('Descartar todas as fotos e campos deste rascunho?', { titulo: 'Descartar rascunho', ok: 'Descartar', perigo: true }))) return;
      clearTimeout(timerSave);
      timerSave = null;
      await limparRascunhoRotulo(db).catch(() => {});
      fecharFolha();
      aviso('Rascunho descartado');
      return;
    }
    if (e.target.closest('[data-digitar]')) {
      fecharFolha();
      setTimeout(() => folhaAlimento(null, { prefill: { codigo: rascunho.codigo, fonte: 'rotulo', nome: '' }, titulo: 'Cadastrar produto', aoSalvar }), 350);
    }
  });

  p.addEventListener('submit', async (e) => {
    const form = e.target.closest('#form-rotulo-rev');
    if (!form) return;
    e.preventDefault();
    const c = lerFormRevisao(form);
    const nome = c.nome.trim();
    const vals = {};
    for (const [k] of CAMPOS_TAB_ROTULO) {
      const t = c[k].trim();
      vals[k] = t === '' ? null : lerNumero(t);
    }
    const porcaoG = c.porcao_g.trim() === '' ? null : lerNumero(c.porcao_g);
    const erro = !nome ? 'Informe o nome do produto.'
      : vals.kcal == null || Number.isNaN(vals.kcal) ? 'Informe as calorias por 100 g.'
      : vals.kcal < 0 || vals.kcal > LIMITES_ROTULO_100G.kcal ? `Calorias devem ficar entre 0 e ${LIMITES_ROTULO_100G.kcal} kcal por 100 g.`
      : Object.entries(vals).some(([k, v]) => v != null && (Number.isNaN(v) || v < 0 || v > LIMITES_ROTULO_100G[k])) ? 'Há valor numérico inválido ou acima do limite por 100 g.'
      : (porcaoG != null && (Number.isNaN(porcaoG) || porcaoG <= 0 || porcaoG > 5000)) ? 'Porção deve ficar entre 1 e 5000 g.' : '';
    const erroEl = form.querySelector('#rot-erro');
    erroEl.textContent = erro;
    if (erro) return;

    const avisos = [avisoKcalMacros(vals)];
    if ((await nomesExistentes()).has(normalizar(nome))) avisos.push('Já existe um alimento com esse nome.');
    const txtAv = avisos.filter(Boolean).join(' ');
    if (txtAv && !confirmado) {
      const avEl = form.querySelector('#rot-av');
      avEl.textContent = txtAv + ' Toque em Salvar novamente para confirmar.';
      avEl.hidden = false;
      confirmado = true;
      return;
    }

    const res = rascunho.resultado || {};
    const porcoes = porcaoG > 0 ? [{ nome: c.porcao_desc.trim().slice(0, 30) || 'porção', g: porcaoG }] : [];
    const ingredientes = c.ingredientesTxt.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean).slice(0, 80);
    const cod = c.codigo.replace(/\D/g, '');
    const falta = CAMPOS_TAB_ROTULO.map(([k]) => k).filter((k) => vals[k] == null);
    const microsEst = rascunho.incluirMicrosEst && res.microsEstimados && Object.keys(res.microsEstimados).length
      ? res.microsEstimados : undefined;

    let eqReg = ctrlEq ? ctrlEq.getRegistro() : eqSelecionado;
    const baseAlim = {
      nome,
      marca: c.marca.trim().slice(0, 50) || undefined,
      fonte: 'rotulo',
      origem: 'rotulo',
      ...vals,
      porcoes,
      codigo: cod || undefined,
      falta: falta.length ? falta : undefined,
      ingredientes: ingredientes.length ? ingredientes : undefined,
      aditivos: res.aditivos?.length ? res.aditivos : undefined,
      nova: res.nova || undefined,
      alertas: res.alertas?.length ? res.alertas : undefined,
      avaliacao: res.avaliacao || undefined,
      microsEstimados: microsEst,
    };
    const ignoradoManual = !!ctrlEq?.foiIgnoradoManual?.();
    if (!eqReg && !ignoradoManual) {
      const baseEq = await carregarBase().catch(() => null);
      if (baseEq) eqReg = escolherEquivalenteAuto(baseAlim, baseEq);
    }
    const novo = await salvarAlimento(eqReg ? aplicarEquivalenteNoAlimento(baseAlim, eqReg) : baseAlim);
    const regKv = eqReg || (ignoradoManual ? { ignorado: true, atualizadoEm: Date.now() } : null);
    if (regKv) await salvarEquivalenteKv(db, novo.id, regKv).catch(() => {});
    clearTimeout(timerSave);
    timerSave = null;
    await limparRascunhoRotulo(db).catch(() => {});
    fecharFolha();
    vibrar(12);
    aviso('Alimento salvo em Meus alimentos');
    aoSalvar?.(novo);
  });

  desenhar();
  if (arquivo) await processarArquivoSlot('tabela', arquivo);
}

registrarReabridor(ID_FOLHA_ROTULO, () => folhaRotulo({ continuar: true }));

function folhaChave(depois) {
  const p = abrirFolha('Chave do Gemini', `<form id="fk" novalidate>
    <p class="mudo" style="margin-top:0">Uma vez só: crie uma chave gratuita em
      <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a>
      (login Google › “Create API key”), copie e cole aqui. <b>Não ative faturamento</b>: assim nunca há cobrança.</p>
    <label class="campo"><span>Chave</span><input type="password" name="chave" autocomplete="off" placeholder="AIza…"></label>
    <p class="erro" id="erro"></p><button class="btn prim bloco">Salvar e continuar</button></form>`);
  $('#fk', p).onsubmit = (e) => {
    e.preventDefault();
    const c = e.target.chave.value.trim();
    if (!chaveValida(c)) { $('#erro', p).textContent = 'Isso não parece uma chave do Gemini: copie de novo no AI Studio.'; return; }
    salvarChave(c);
    fecharFolha();
    setTimeout(depois, 350);
  };
}

// ---------- Estimar e revisar ----------

async function processar(p, chamada, ctx) {
  p.innerHTML = p.innerHTML.split('</h2>')[0] + `</h2>${ctx.url ? `<img src="${esc(ctx.url)}" alt="" class="ia-foto" decoding="async">` : ''}
    <p class="mudo" id="ia-st" role="status">Estimando com a IA…</p>`;
  try {
    const [r, cat] = await Promise.all([chamada(), catalogo()]);
    if (!p.isConnected) return;
    revisar(p, { ...r, cat, ...ctx });
  } catch (e) {
    if (ctx.rascunhoId) {
      salvarRascunhoMidia(db, { id: ctx.rascunhoId, erro: e?.message || 'Falha ao analisar foto.' }).catch(() => {});
    }
    if (!p.isConnected) return;
    $('#ia-st', p).innerHTML = `<span class="erro">${esc(e.message)}</span><br><span class="mudo">Foto salva no aparelho e na nuvem — você pode tentar de novo agora ou depois.</span>`;
    p.insertAdjacentHTML('beforeend', '<button class="btn prim bloco" data-de-novo style="margin-top:8px">Tentar de novo</button>');
    p.querySelector('[data-de-novo]').onclick = () => { if (ctx.url) URL.revokeObjectURL(ctx.url); fecharFolha(); setTimeout(ctx.deNovo, 350); };
  }
}

/** Nutrientes de um item na revisão: da base (food por 100 g) ou da IA (escalados pelos gramas). */
export function nutrientesRevisao(it, food, g) {
  if (food) return nutrientesPorGramas(food, g).n;
  const f = it.g > 0 ? g / it.g : 1;
  return { kcal: it.kcal * f, prot: it.prot * f, carb: it.carb * f, gord: it.gord * f, fibra: it.fibra != null ? it.fibra * f : null };
}

function revisar(p, { itens: visiveis, ocultos = [], obs, cat, blob, url, guardar, data, refId, aoLancar, origem, receita, rascunhoId }) {
  const refs = estado.config.refeicoes;
  // ingredientes ocultos prováveis (óleo, molho, açúcar) entram no fim, desmarcados
  const itens = [...visiveis, ...ocultos];
  const corresp = itens.map((it) => correspondencias(cat.indice, it));
  const casadosTaco = corresp.filter((c) => c.exata).length;
  const CONF = { alta: 'confiança alta', media: 'confiança média', baixa: 'confiança baixa' };
  const INCERTEZA = { alta: 0.1, media: 0.2, baixa: 0.3 };
  const linha = (it, i) => {
    const c = corresp[i];
    const gBase = Math.round(it.g || 100);
    const inc = it.confianca ? INCERTEZA[it.confianca] : 0.2;
    const faixaTxt = it.confianca ? `±${Math.round(inc * 100)}% (${Math.max(5, Math.round(gBase * (1 - inc)))}–${Math.round(gBase * (1 + inc))} g)` : '';
    const chaveAp = c.exata && c.opcoes[0] ? c.opcoes[0].id : it.nome;
    const hab = consultarPorcaoAprendida(estado.config.porcoesAprendidas, chaveAp);
    return `<div class="ia-item" data-i="${i}">
      <label class="linha"><input type="checkbox" data-usar ${it.oculto ? '' : 'checked'} style="flex:0;width:22px;height:22px"><b style="flex:1">${esc(it.nome)}</b>
        ${it.confianca ? `<span class="selo ${it.confianca === 'alta' ? 'alta' : it.confianca === 'baixa' ? 'baixa' : ''}">${CONF[it.confianca]}</span>` : ''}</label>
      ${it.oculto ? `<p class="mudo ia-oculto">${ic('eye-off', 'p')} Provável ingrediente oculto${it.motivo ? `: ${esc(it.motivo)}` : ''}. Marque se estava no prato.</p>` : ''}
      <div class="ia-linha2"><select name="fonte" aria-label="De onde vêm os nutrientes">
          ${c.opcoes.map((f, k) => `<option value="${esc(f.id)}" ${c.exata && k === 0 ? 'selected' : ''}>${esc(f.nome)}</option>`).join('')}
          <option value="${IA}" ${c.exata ? '' : 'selected'}>Valores estimados pela IA</option></select>
        <label class="ia-g"><input type="text" inputmode="decimal" name="g" value="${fmtNum(gBase)}" aria-label="Gramas"><span>g</span></label></div>
      <div class="mudo num ia-n"></div>
      ${faixaTxt || hab ? `<div class="linha" style="gap:6px;margin-top:4px;flex-wrap:wrap">
        ${faixaTxt ? `<small class="mudo">Faixa: ${faixaTxt}</small>` : ''}
        ${hab ? `<button type="button" class="btn texto peq" data-usar-hab="${i}" data-hab-g="${Math.round(hab.g)}" style="min-height:28px;padding:0 6px;font-size:var(--fs-12)">Usar habitual (${Math.round(hab.g)} g)</button>` : ''}
      </div>` : ''}</div>`;
  };
  p.innerHTML = p.innerHTML.split('</h2>')[0] + `</h2>${url ? `<img src="${esc(url)}" alt="" class="ia-foto" decoding="async">` : ''}
    ${visiveis.length ? `<p class="nota">${ic('circle-check', 'p')} ${casadosTaco} de ${itens.length} itens casados com TACO/TBCA${casadosTaco === itens.length ? ' — micronutrientes completos.' : ' — selecione a tabela quando possível.'}</p>` : ''}
    ${obs ? `<p class="nota">${esc(obs)}</p>` : ''}
    ${itens.length ? itens.map(linha).join('') : '<p class="erro">Nenhum alimento reconhecido. Tente de novo ou use a Adição rápida.</p>'}
    <p class="num" id="ia-tot" style="font-weight:600"></p>
    ${receita ? '' : `<label class="campo"><span>Refeição</span><select name="ref">${refs.map((r) => `<option value="${r.id}" ${r.id === refId ? 'selected' : ''}>${esc(r.nome)}</option>`).join('')}</select></label>`}
    <p class="erro" id="erro"></p>
    <button class="btn prim bloco" data-lancar ${itens.length ? '' : 'disabled'}>${receita ? 'Criar receita' : 'Lançar'}</button>
    <p class="mudo">${receita ? 'Entram na receita os ingredientes ligados à TACO/Meus alimentos; depois você confere nome, porções e peso final.'
      : 'Da TACO: entra como alimento normal (dá para mudar os gramas no diário). Da IA: entra como Adição rápida.'}</p>`;
  const ler = () => $$('.ia-item', p).map((el) => {
    const it = itens[Number(el.dataset.i)];
    const fonte = $('[name=fonte]', el).value;
    const food = fonte === IA ? null : cat.porId.get(fonte);
    const g = lerNumero($('[name=g]', el).value);
    return { el, it, food, g, usar: $('[data-usar]', el).checked, n: Number.isNaN(g) ? null : nutrientesRevisao(it, food, g) };
  });
  const atualizar = () => {
    const l = ler();
    for (const x of l) x.el.querySelector('.ia-n').textContent = x.n
      ? `${fmtKcal(x.n.kcal)} kcal · P ${fmtMacro(x.n.prot)} · C ${fmtMacro(x.n.carb)} · G ${fmtMacro(x.n.gord)}${x.food ? '' : ' · estimativa'}` : 'Peso inválido';
    const sel = l.filter((x) => x.usar && x.n);
    const s = (k) => sel.reduce((a, x) => a + (x.n[k] || 0), 0);
    $('#ia-tot', p).textContent = `Total: ${fmtKcal(s('kcal'))} kcal · P ${fmtMacro(s('prot'))} · C ${fmtMacro(s('carb'))} · G ${fmtMacro(s('gord'))}`;
    const b = $('[data-lancar]', p);
    if (b && !receita) b.textContent = sel.length ? `Lançar ${sel.length} ${sel.length === 1 ? 'item' : 'itens'}` : 'Lançar';
  };
  p.oninput = atualizar; p.onchange = atualizar;
  p.querySelectorAll('[data-usar-hab]').forEach((b) => {
    b.onclick = () => {
      const box = p.querySelector(`.ia-item[data-i="${b.dataset.usarHab}"] [name=g]`);
      if (box) { box.value = fmtNum(Number(b.dataset.habG)); atualizar(); }
    };
  });
  atualizar();
  $('[data-lancar]', p).onclick = async () => {
    const sel = ler().filter((x) => x.usar);
    const erro = !sel.length ? 'Marque ao menos um alimento.'
      : sel.some((x) => !(x.g > 0) || x.g > 5000) ? 'Confira os pesos (entre 1 e 5000 g).' : '';
    $('#erro', p).textContent = erro;
    if (erro) return;
    if (receita) {
      const r = await criarReceitaDe(sel, obs);
      if (r.erro) { $('#erro', p).textContent = r.erro; return; }
      if (rascunhoId) await removerRascunhoMidia(db, rascunhoId).catch(() => {});
      if (url) URL.revokeObjectURL(url);
      fecharFolha();
      aviso(`Receita criada com ${r.rec.ingredientes.length} ingrediente(s)${r.fora ? ` · ${r.fora} sem correspondência ficou(aram) de fora` : ''}`, { ms: 7000 });
      setTimeout(() => { location.hash = '#receita?id=' + encodeURIComponent(r.rec.id); }, 350);   // depois de a folha sair do histórico
      return;
    }
    const novaRef = $('[name=ref]', p).value, nomeRef = refs.find((r) => r.id === novaRef)?.nome;
    const antes = await lerDia(data);
    let d = antes, kcal = 0;
    let aprendidas = { ...(estado.config.porcoesAprendidas || {}) };
    for (const x of sel) {
      const item = x.food ? criarItem(x.food, x.g)
        : { ...criarItemRapido({ nome: `${x.it.nome} (≈${fmtNum(Math.round(x.g))} g)`, kcal: x.n.kcal, prot: x.n.prot, carb: x.n.carb, gord: x.n.gord, fibra: x.n.fibra, sodio_mg: null }), fonte: origem };
      if (x.food) registrarRecente(x.food.id);
      aprendidas = atualizarPorcaoAprendida(aprendidas, x.food ? x.food.id : x.it.nome, x.g);
      kcal += x.n.kcal;
      d = adicionarItem(d, novaRef, nomeRef, item);
    }
    estado.config.porcoesAprendidas = aprendidas;
    await salvarConfig();
    await gravarDia(d);
    if (rascunhoId) await removerRascunhoMidia(db, rascunhoId).catch(() => {});
    let fotoId = null;
    if (guardar && blob) {
      try {
        const fotos = await fotosDe(data, novaRef);
        fotoId = uid();
        fotos.push({ id: fotoId, blob, obs: `Estimativa IA: ${fmtKcal(kcal)} kcal`, ts: Date.now() });
        await gravarFotos(data, novaRef, fotos);
      } catch (e) { console.warn('Foto não guardada', e); fotoId = null; }
    }
    if (url) URL.revokeObjectURL(url);
    fecharFolha();
    await aoLancar?.();
    aviso(`${sel.length} item(ns) → ${nomeRef}`, { acao: async () => {
      await gravarDia(antes);
      if (fotoId) await gravarFotos(data, novaRef, (await fotosDe(data, novaRef)).filter((f) => f.id !== fotoId));
      aoLancar?.();
    } });
  };
}
