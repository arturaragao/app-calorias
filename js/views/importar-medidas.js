// views/importar-medidas.js — "Colar histórico": importa dobras e circunferências antigas de um texto (fica só no aparelho/sync).

import { db } from '../db.js';
import { estado, salvarConfig } from '../state.js';
import { CIRC_PADRAO, calcularDobras, lerHistoricoTexto, sitioPorNome, circPorNome, SITIOS } from '../body.js';
import { idadePerfil } from './onboarding.js';
import { $, esc, aviso, abrirFolha, fecharFolha } from '../ui.js';
import { fmtData, fmtNum, lerNumero, uid } from '../utils.js';

const slug = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Peso registrado mais perto da data (até 10 dias), ou null. */
async function pesoPerto(data) {
  const alvo = Date.parse(data);
  let melhor = null;
  for (const [k, v] of await db.getAll('weights')) {
    const kg = Array.isArray(v) ? v.at(-1)?.kg : v?.kg;
    const dist = Math.abs(Date.parse(k) - alvo) / 86400000;
    if (kg > 0 && dist <= 10 && (!melhor || dist < melhor.dist)) melhor = { kg, dist };
  }
  return melhor?.kg ?? null;
}

export function abrirImportar(aoTerminar) {
  const p = abrirFolha('Colar histórico de medidas', `<form id="fi">
    <p class="mudo">Um bloco por data. Cabeçalho <b>Dobras dd/mm/aaaa peso 88,9</b> ou <b>Medidas dd/mm/aaaa</b>; depois uma linha por medida, como <b>Bíceps 4</b>. Picanha conta como lombar.</p>
    <textarea name="txt" rows="10" style="width:100%;font-family:inherit" placeholder="Dobras 15/02/2026 peso 88,9&#10;Bíceps 4&#10;Picanha 28&#10;&#10;Medidas 15/02/2026&#10;Cintura 88"></textarea>
    <div id="prev"></div><p class="erro" id="erro"></p>
    <button type="button" class="btn bloco" data-ler>Conferir</button></form>`);
  const f = $('#fi', p);
  let lido = null;
  p.querySelector('[data-ler]').onclick = async () => {
    lido = lerHistoricoTexto(f.txt.value);
    if (!lido.dobras.length && !lido.medidas.length) { $('#erro', p).textContent = 'Nenhum bloco com data encontrado.'; return; }
    for (const d of lido.dobras) d.peso ??= await pesoPerto(d.data);
    $('#erro', p).textContent = lido.erros.length ? `Linhas ignoradas: ${lido.erros.slice(0, 4).join(' · ')}` : '';
    $('#prev', p).innerHTML = `${lido.dobras.map((d, i) => `<div class="linha" style="min-height:44px"><span style="flex:1">Dobras ${fmtData(d.data)} · ${d.linhas.length} dobras</span>
      <label style="flex:0 0 110px"><input type="text" inputmode="decimal" name="peso${i}" value="${d.peso ? fmtNum(d.peso) : ''}" placeholder="peso kg" aria-label="Peso em ${fmtData(d.data)}"></label></div>`).join('')}
      ${lido.medidas.map((m) => `<p class="mudo" style="margin:4px 0">Medidas ${fmtData(m.data)} · ${m.linhas.length} medidas</p>`).join('')}
      <p class="mudo">Sem peso, a avaliação fica só com a soma das dobras.</p>
      <button class="btn prim bloco">Importar</button>`;
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (!lido) return;
    const perfil = estado.perfil, idade = idadePerfil(perfil), defs = (estado.config.circDef ||= structuredClone(CIRC_PADRAO));
    const existentes = (await db.getAll('skinfolds')).map(([, v]) => v);
    const novosIds = [], antesCirc = {};
    let nD = 0, nM = 0;
    for (const [i, d] of lido.dobras.entries()) {
      const peso = lerNumero(f[`peso${i}`]?.value || '') || null, valores = {}, nomes = {};
      for (const { nome, v } of d.linhas) {
        const id = sitioPorNome(nome) || 'x' + slug(nome);
        valores[id] = v; nomes[id] = SITIOS[id] || nome;
      }
      let r;
      try { r = calcularDobras('parrillo', valores, { sexo: perfil.sexo, idade, peso: peso || 1 }); } catch { r = null; }
      const sitios = r?.sitios || Object.keys(valores);
      const soma = r?.soma ?? sitios.reduce((s, k) => s + valores[k], 0);
      if (existentes.some((x) => x.data === d.data && Math.abs((x.soma || 0) - soma) < 0.01)) continue;
      const pct = r && peso ? r.pct : null, mGorda = pct != null ? (peso * pct) / 100 : null;
      const reg = { id: uid(), ts: Date.now(), data: d.data, protocolo: r ? 'parrillo' : 'personalizado', valores, sexo: perfil.sexo, idade, peso,
        soma, dc: null, pct, mGorda, mMagra: mGorda != null ? peso - mGorda : null, sitios, nomes, importado: true };
      await db.put('skinfolds', reg.id, reg); novosIds.push(reg.id); nD++;
    }
    for (const m of lido.medidas) {
      const novos = {};
      for (const { nome, v } of m.linhas) {
        let id = circPorNome(nome, defs);
        if (!id) { id = 'x' + uid(); defs.push({ id, nome }); }
        novos[id] = v;
      }
      const atual = await db.get('circumferences', m.data);
      antesCirc[m.data] = atual || null;
      await db.put('circumferences', m.data, { valores: { ...(atual?.valores || {}), ...novos } }); nM++;
    }
    await salvarConfig();
    fecharFolha();
    aoTerminar?.();
    aviso(`Importado: ${nD} avaliações de dobras e ${nM} medições`, { ms: 6000, acao: async () => {
      for (const id of novosIds) await db.del('skinfolds', id);
      for (const [data, v] of Object.entries(antesCirc)) v ? await db.put('circumferences', data, v) : await db.del('circumferences', data);
      aoTerminar?.();
    } });
  };
}
