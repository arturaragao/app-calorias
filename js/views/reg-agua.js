// views/reg-agua.js — água do dia: meta baseada em evidência (EFSA 2010) explicada, botões rápidos e ajuste manual opcional.

import { db } from '../db.js';
import { estado, salvarConfig, pesoAtual } from '../state.js';
import { $, aviso, abrirFolha, fecharFolha } from '../ui.js';
import { chaveData, somarDias, fmtData, fmtNum, lerNumero } from '../utils.js';
import { metaAguaEFSA } from '../nutri-plus.js';
import { diaTeveTreino } from '../diary.js';

export const AGUA_PADRAO = { copoMl: 250, metaMl: 2000, modo: 'efsa', calor: false };
const cfg = () => ({ ...AGUA_PADRAO, ...(estado.config.agua || {}) });
let data = chaveData();

export const totalAgua = (reg) => (reg?.itens || []).reduce((s, i) => s + i.ml, 0);

/** Resolve a meta de água efetiva do dia (EFSA automática por padrão ou manual se escolhido). */
export function metaAguaAtual(config = estado.config, perfil = estado.perfil, pesoKg = 0, { treino = false } = {}) {
  const c = { ...AGUA_PADRAO, ...(config?.agua || {}) };
  const efsa = metaAguaEFSA({ sexo: perfil?.sexo || 'M', pesoKg: pesoKg || perfil?.peso || 0, treino, calor: !!c.calor });
  const usaEfsa = c.modo !== 'manual';
  return {
    copoMl: c.copoMl,
    modo: usaEfsa ? 'efsa' : 'manual',
    calor: !!c.calor,
    metaMl: usaEfsa ? efsa.metaBebidaMl : c.metaMl,
    efsa,
    explicacao: usaEfsa ? efsa.explicacao : `Meta manual (${fmtNum(c.metaMl)} ml). Referência EFSA: ${fmtNum(efsa.metaBebidaMl)} ml em líquidos.`,
  };
}

export async function render(el) {
  const c = cfg();
  const [reg, peso, diaReg, workouts] = await Promise.all([
    db.get('water', data),
    pesoAtual().catch(() => 0),
    db.get('diary', data).catch(() => null),
    db.getAll('workouts').catch(() => []),
  ]);
  const waterReg = reg || { itens: [] };
  const treino = diaTeveTreino(diaReg, data, workouts);
  const ag = metaAguaAtual(estado.config, estado.perfil, peso, { treino });
  const total = totalAgua(waterReg);
  const pct = Math.min(100, (total / Math.max(1, ag.metaMl)) * 100);
  const copos = total / ag.copoMl;
  el.innerHTML = `
    <div class="card">
      <div class="linha" style="margin-bottom:8px">
        <button class="ico" data-dia="-1" aria-label="Dia anterior" style="flex:0 0 44px">‹</button>
        <b style="text-align:center">${data === chaveData() ? 'Hoje' : fmtData(data)}</b>
        <button class="ico" data-dia="1" aria-label="Próximo dia" style="flex:0 0 44px" ${data >= chaveData() ? 'disabled' : ''}>›</button></div>
      <p class="num" style="font-size:1.75rem;font-weight:700;margin:4px 0;text-align:center">${fmtNum(total)} <span class="mudo" style="font-size:1rem">/ ${fmtNum(ag.metaMl)} ml</span></p>
      <p class="mudo" style="text-align:center;margin:0 0 4px">${fmtNum(Math.round(copos * 10) / 10)} copo(s) de ${fmtNum(ag.copoMl)} ml</p>
      <p class="mudo" style="text-align:center;margin:0 0 10px;font-size:.82rem">${ag.explicacao}</p>
      <div class="barra"><div class="trilho" style="height:12px"><div class="enche" style="width:${pct}%;background:var(--agua)"></div></div></div>
      <div class="grade2" style="margin-top:10px">
        <button class="btn prim" data-add="${ag.copoMl}">+ 1 copo (${fmtNum(ag.copoMl)} ml)</button>
        <button class="btn" data-add="500">+ 500 ml</button>
        <button class="btn" data-livre>+ Outro valor</button>
        <button class="btn" data-desfazer ${waterReg.itens.length ? '' : 'disabled'}>Desfazer último</button>
      </div>
    </div>
    <form class="card" id="fc" novalidate><h2 style="margin-bottom:8px">Ajustes</h2>
      <label class="linha-chave" style="margin-bottom:8px"><span>Meta automática (EFSA)<small>2,5 L H / 2,0 L M total, ~20% dos alimentos</small></span>
        <span class="chave"><input type="checkbox" name="usaEfsa" ${ag.modo === 'efsa' ? 'checked' : ''}><i></i></span></label>
      <label class="linha-chave" style="margin-bottom:10px"><span>Dia quente (+400 ml)<small>Ajusta a meta de hidratação no calor</small></span>
        <span class="chave"><input type="checkbox" name="calor" ${ag.calor ? 'checked' : ''}><i></i></span></label>
      <div class="grade2">
        <label class="campo"><span>Tamanho do copo (ml)</span><input type="text" inputmode="numeric" name="copo" value="${ag.copoMl}"></label>
        <label class="campo"><span>Meta manual (ml)</span><input type="text" inputmode="numeric" name="meta" value="${c.metaMl}" ${ag.modo === 'efsa' ? 'disabled' : ''}></label>
      </div>
      <p class="erro" id="erro"></p><button class="btn bloco">Salvar ajustes</button></form>`;

  const adicionar = async (ml) => {
    const r = (await db.get('water', data)) || { itens: [] };
    r.itens.push({ ts: Date.now(), ml });
    await db.put('water', data, r);
    render(el);
  };
  el.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.dia) { data = somarDias(data, Number(b.dataset.dia)); if (data > chaveData()) data = chaveData(); return render(el); }
    if (b.dataset.add) return adicionar(Number(b.dataset.add));
    if ('desfazer' in b.dataset) {
      const r = await db.get('water', data);
      const rem = r.itens.pop();
      await db.put('water', data, r);
      aviso(`${fmtNum(rem.ml)} ml removidos`);
      return render(el);
    }
    if ('livre' in b.dataset) {
      const p = abrirFolha('Adicionar água', `<form id="fl"><label class="campo"><span>Quantidade (ml)</span>
        <input type="text" inputmode="numeric" name="ml"></label><p class="erro" id="erro"></p><button class="btn prim bloco">Adicionar</button></form>`);
      $('#fl', p).onsubmit = (ev) => {
        ev.preventDefault();
        const ml = lerNumero(ev.target.ml.value);
        if (!(ml > 0 && ml <= 5000)) { $('#erro', p).textContent = 'Informe de 1 a 5000 ml.'; return; }
        fecharFolha(); adicionar(ml);
      };
    }
  };
  const fc = $('#fc', el);
  fc.usaEfsa.onchange = () => { fc.meta.disabled = fc.usaEfsa.checked; };
  fc.onsubmit = async (e) => {
    e.preventDefault();
    const copo = lerNumero(e.target.copo.value), meta = lerNumero(e.target.meta.value);
    const usaEfsa = !!e.target.usaEfsa.checked;
    const calor = !!e.target.calor.checked;
    if (!(copo >= 20 && copo <= 2000) || (!usaEfsa && !(meta >= 250 && meta <= 10000))) {
      $('#erro', el).textContent = 'Copo: 20–2000 ml; meta manual: 250–10000 ml.';
      return;
    }
    estado.config.agua = { copoMl: copo, metaMl: meta >= 250 ? meta : c.metaMl, modo: usaEfsa ? 'efsa' : 'manual', calor };
    await salvarConfig();
    aviso('Ajustes de água salvos');
    render(el);
  };
}
