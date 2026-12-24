// views/alimento-form.js — criar/editar alimento personalizado (ou duplicar um da base).

import { salvarAlimento, apagarAlimento, paraPor100, avisoKcalMacros, nomesExistentes } from '../custom.js';
import { carregarBase } from '../foods.js';
import { aplicarEquivalenteNoAlimento, salvarEquivalenteKv, lerEquivalentesKv, escolherEquivalenteAuto } from '../micros.js';
import { montarSeletorEquivalente } from './micros-ui.js';
import { db } from '../db.js';
import { abrirFolha, fecharFolha, esc, aviso, confirmar } from '../ui.js';
import { fmtNum, lerNumero, normalizar } from '../utils.js';
import { limparCodigo } from '../off.js';

const CAMPOS = [
  ['kcal', 'Calorias (kcal)'], ['prot', 'Proteína (g)'], ['carb', 'Carboidrato (g)'],
  ['gord', 'Gordura (g)'], ['fibra', 'Fibra (g)'], ['sodio_mg', 'Sódio (mg)'],
];

/**
 * food: alimento existente (editar) ou null (novo). opcoes: { duplicarDe, aoSalvar(food), aoApagar() }
 * Os valores podem ser digitados por qualquer quantidade de referência (ex.: porção do rótulo);
 * são guardados por 100 g.
 */
export function folhaAlimento(food, opcoes = {}) {
  const origem = food || opcoes.prefill || opcoes.duplicarDe || {};
  const editando = !!food;
  const porcao = origem.porcoes?.[0];
  // opcoes.baseG: mostra os valores referentes a essa quantidade (ex.: porção do rótulo); são guardados por 100 g
  const base = opcoes.baseG > 0 ? opcoes.baseG : 100;
  const mostrar = (v) => (v == null ? '' : fmtNum(Math.round(((v * base) / 100) * 10) / 10));
  const fonteIni = editando || opcoes.prefill ? origem.fonte || '' : opcoes.duplicarDe ? (origem.fonte || '') + ' (editado)' : 'rótulo';
  const painel = abrirFolha(opcoes.titulo || (editando ? 'Editar alimento' : opcoes.duplicarDe ? 'Duplicar e editar' : 'Novo alimento'), `
    <form id="fa" novalidate>
      ${opcoes.nota ? `<p class="nota">${opcoes.nota}</p>` : ''}
      <label class="campo"><span>Nome</span><input type="text" name="nome" maxlength="80" value="${esc(opcoes.duplicarDe && !editando ? origem.nome + ' (meu)' : origem.nome || '')}"></label>
      <label class="campo"><span>Marca (opcional)</span><input type="text" name="marca" maxlength="50" value="${esc(origem.marca || '')}" placeholder="ex.: Growth, Piracanjuba, Itambé"></label>
      <label class="campo"><span>Fonte (ex.: rótulo, TBCA, nutricionista)</span><input type="text" name="fonte" maxlength="40"
        value="${esc(fonteIni)}"></label>
      <label class="campo"><span>Valores abaixo referentes a quantos gramas?</span>
        <input type="text" inputmode="decimal" name="baseG" value="${base}"></label>
      <div class="grade2">${CAMPOS.map(([k, r]) => `<label class="campo"><span>${r}</span>
        <input type="text" inputmode="decimal" name="${k}" value="${base === 100 ? fmtNum(origem[k]) : mostrar(origem[k])}"></label>`).join('')}</div>
      <div class="grade2">
        <label class="campo"><span>Porção (nome, opcional)</span><input type="text" name="pNome" maxlength="30" value="${esc(porcao?.nome || '')}" placeholder="ex.: scoop"></label>
        <label class="campo"><span>Porção (g)</span><input type="text" inputmode="decimal" name="pG" value="${fmtNum(porcao?.g)}"></label>
      </div>
      <label class="campo"><span>Código de barras (opcional)</span><input type="text" inputmode="numeric" name="codigo" value="${esc(origem.codigo || '')}"></label>
      ${origem.mic && Object.values(origem.mic).some((v) => v != null) ? '' : '<div class="rot-sec" id="fa-eq-slot"></div>'}
      <p class="nota alerta" id="av" hidden></p>
      <p class="erro" id="erro"></p>
      <div class="linha">${editando ? '<button type="button" class="btn perigo" data-apagar>Excluir</button>' : ''}
        <button class="btn prim">Salvar</button></div>
    </form>`);
  const f = painel.querySelector('#fa');
  let confirmado = false;
  let ctrlEq = null;
  let eqEscolhido = origem.equivalenteRef || null;

  const eqSlot = painel.querySelector('#fa-eq-slot');
  if (eqSlot) {
    Promise.all([carregarBase(), editando ? lerEquivalentesKv(db) : Promise.resolve({})]).then(([base, eqMapa]) => {
      if (!eqSlot.isConnected) return;
      const eqIni = origem.equivalenteRef || (editando && eqMapa[food.id]) || null;
      const d0 = ler();
      const por100Ini = d0.baseG > 0 ? paraPor100(d0.v, d0.baseG) : {};
      const ehOFF = String(origem.fonte || '').toLowerCase().includes('open food');
      ctrlEq = montarSeletorEquivalente(eqSlot, {
        produto: {
          nome: d0.nome || origem.nome || '',
          marca: origem.marca || '',
          ingredientes: origem.ingredientes || [],
          ...por100Ini,
        },
        base,
        eqInicial: eqIni,
        preselecionar: !eqIni && (ehOFF || !!origem.nome),
        aoMudar: (reg) => { eqEscolhido = reg; },
      });
      eqEscolhido = ctrlEq.getRegistro();
    }).catch(() => {});
  }

  const ler = () => {
    const v = {};
    for (const [k] of CAMPOS) { const t = f[k].value.trim(); v[k] = t === '' ? null : lerNumero(t); }
    return { nome: f.nome.value.trim(), marca: f.marca.value.trim(), fonte: f.fonte.value.trim(), baseG: lerNumero(f.baseG.value), v,
      pNome: f.pNome.value.trim(), pG: lerNumero(f.pG.value), codigo: f.codigo.value.replace(/\D/g, '') };
  };
  let timerEq = null;
  f.addEventListener('input', (e) => {
    if (e.target.closest('[data-eq-busca]')) return;
    confirmado = false;
    painel.querySelector('#av').hidden = true;
    if (ctrlEq) {
      clearTimeout(timerEq);
      timerEq = setTimeout(() => {
        const d = ler();
        const p100 = d.baseG > 0 ? paraPor100(d.v, d.baseG) : {};
        ctrlEq?.atualizarProduto({
          nome: d.nome, marca: d.marca || '', ingredientes: origem.ingredientes || [], ...p100,
        });
        eqEscolhido = ctrlEq?.getRegistro() || null;
      }, 350);
    }
  });

  f.onclick = async (e) => {
    if (!e.target.closest('[data-apagar]')) return;
    if (!(await confirmar(`Excluir "${food.nome}"? Itens já lançados no diário não mudam.`, { titulo: 'Excluir alimento', ok: 'Excluir', perigo: true }))) return;
    const antes = await apagarAlimento(food.id);
    fecharFolha();
    aviso('Alimento excluído', { acao: async () => { await salvarAlimento(antes); opcoes.aoSalvar?.(antes); } });
    opcoes.aoApagar?.();
  };

  f.onsubmit = async (e) => {
    e.preventDefault();
    const d = ler();
    const erro = !d.nome ? 'Informe o nome.'
      : !(d.baseG > 0 && d.baseG <= 5000) ? 'A quantidade de referência deve ficar entre 1 e 5000 g.'
      : d.v.kcal == null || Number.isNaN(d.v.kcal) ? 'Informe as calorias.'
      : Object.values(d.v).some((x) => Number.isNaN(x)) ? 'Há um número inválido.'
      : Object.values(d.v).some((x) => x != null && x < 0) ? 'Valores não podem ser negativos.'
      : (d.pNome || f.pG.value.trim()) && !(d.pG > 0 && d.pG <= 5000) ? 'Porção: informe os gramas (até 5000).' : '';
    painel.querySelector('#erro').textContent = erro;
    if (erro) return;
    const por100 = paraPor100(d.v, d.baseG);
    // avisos que pedem confirmação (não bloqueiam)
    const avisos = [avisoKcalMacros(d.v)];
    if (por100.kcal > 900) avisos.push('Mais de 900 kcal por 100 g é fisicamente improvável.');
    if (!editando && (await nomesExistentes()).has(normalizar(d.nome))) avisos.push('Já existe um alimento com esse nome.');
    if (d.codigo && !limparCodigo(d.codigo)) avisos.push('O código de barras não tem 8, 12, 13 ou 14 dígitos.');
    const txt = avisos.filter(Boolean).join(' ');
    if (txt && !confirmado) {
      const av = painel.querySelector('#av');
      av.textContent = txt + ' Toque em Salvar de novo para confirmar.'; av.hidden = false; confirmado = true;
      return;
    }
    const porcoes = [];
    if (d.pG > 0) porcoes.push({ nome: d.pNome || 'porção', g: d.pG });
    else if (d.baseG !== 100) porcoes.push({ nome: 'porção', g: d.baseG });
    const falta = Object.keys(por100).filter((k) => por100[k] == null);
    let eqReg = ctrlEq ? ctrlEq.getRegistro() : eqEscolhido;
    const payload = {
      ...(editando ? food : {}), nome: d.nome, fonte: d.fonte, origem: food?.origem || opcoes.prefill?.origem || 'manual',
      ...por100, porcoes, codigo: d.codigo || undefined, falta: falta.length ? falta : undefined,
      marca: d.marca ? d.marca.slice(0, 50) : undefined,
      ...(origem.nova ? { nova: origem.nova } : {}),
      ...(origem.ingredientes?.length ? { ingredientes: origem.ingredientes } : {}),
      ...(origem.aditivos?.length ? { aditivos: origem.aditivos } : {}),
      ...(origem.alertas?.length ? { alertas: origem.alertas } : {}),
      ...(origem.avaliacao ? { avaliacao: origem.avaliacao } : {}),
      ...(origem.microsEstimados && Object.keys(origem.microsEstimados).length ? { microsEstimados: origem.microsEstimados } : {}),
    };
    const ignoradoManual = !!ctrlEq?.foiIgnoradoManual?.();
    if (eqSlot && !eqReg && !ignoradoManual) {
      const baseEq = await carregarBase().catch(() => null);
      if (baseEq) eqReg = escolherEquivalenteAuto(payload, baseEq);
    }
    const novo = await salvarAlimento(eqSlot ? aplicarEquivalenteNoAlimento(payload, eqReg) : payload);
    if (eqSlot) {
      const regKv = eqReg || (ignoradoManual ? { ignorado: true, atualizadoEm: Date.now() } : null);
      if (regKv) await salvarEquivalenteKv(db, novo.id, regKv).catch(() => {});
    }
    fecharFolha();
    aviso(editando ? 'Alimento atualizado' : 'Alimento salvo em Meus alimentos');
    opcoes.aoSalvar?.(novo);
  };
}
