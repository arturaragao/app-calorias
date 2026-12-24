// views/reg-agua.js — água do dia: meta baseada em evidência (EFSA 2010) integrada a peso, treino e clima local
// (temperatura e umidade relativa do ar via Open-Meteo), botões rápidos e ajuste manual opcional.

import { db } from '../db.js';
import { estado, salvarConfig, pesoAtual } from '../state.js';
import { ic } from '../icones.js';
import { $, esc, aviso, abrirFolha, fecharFolha } from '../ui.js';
import { chaveData, somarDias, fmtData, fmtNum, lerNumero } from '../utils.js';
import { metaAguaEFSA } from '../nutri-plus.js';
import { diaTeveTreino } from '../diary.js';
import { lerClimaCache, atualizarClimaHoje, buscarCidades, limparClimaCacheHoje, calcularAjusteAguaClima } from '../clima.js';

export const AGUA_PADRAO = { copoMl: 250, metaMl: 2000, modo: 'efsa', calor: false, climaAuto: true, modoLocal: 'gps', cidade: null };
const cfg = () => ({ ...AGUA_PADRAO, ...(estado.config.agua || {}) });
let data = chaveData();
let gerRender = 0;

export const totalAgua = (reg) => (reg?.itens || []).reduce((s, i) => s + i.ml, 0);

/** Resolve a meta de água efetiva do dia (EFSA + peso + treino + clima local por padrão, ou manual se escolhido). */
export function metaAguaAtual(config = estado.config, perfil = estado.perfil, pesoKg = 0, { treino = false, clima = undefined, data: dataRef = null } = {}) {
  const c = { ...AGUA_PADRAO, ...(config?.agua || {}) };
  const diaAlvo = dataRef || chaveData();
  const climaEfetivo = c.climaAuto !== false
    ? (clima !== undefined ? clima : lerClimaCache(diaAlvo))
    : null;
  const efsa = metaAguaEFSA({
    sexo: perfil?.sexo || 'M',
    pesoKg: pesoKg || perfil?.peso || 0,
    treino,
    calor: !!c.calor,
    clima: climaEfetivo,
  });
  const usaEfsa = c.modo !== 'manual';
  return {
    copoMl: c.copoMl,
    modo: usaEfsa ? 'efsa' : 'manual',
    calor: !!c.calor,
    climaAuto: c.climaAuto !== false,
    modoLocal: c.modoLocal || (c.cidade?.lat != null ? 'cidade' : 'gps'),
    cidade: c.cidade || null,
    climaDados: climaEfetivo,
    metaMl: usaEfsa ? efsa.metaBebidaMl : c.metaMl,
    efsa,
    explicacao: usaEfsa
      ? efsa.explicacao
      : `Meta manual (${fmtNum(c.metaMl)} ml). Referência EFSA: ${fmtNum(efsa.metaBebidaMl)} ml em líquidos.`,
  };
}

function htmlBlocoClima(ag, ehHoje, treino) {
  if (!ag.climaAuto) {
    return `<div class="agua-clima-box">
      <div class="agua-clima-topo">
        <span>${ic('thermometer', 'p')} <b>Clima local desativado</b></span>
        <span class="mudo">Ajuste manual</span>
      </div>
      <p class="mudo" style="margin:4px 0 0;font-size:var(--fs-13)">Ative “Ajustar água pelo clima local” em Ajustes abaixo para somar o suor estimado pela temperatura e umidade da sua cidade.</p>
    </div>`;
  }
  const dados = ag.climaDados;
  const calc = dados ? calcularAjusteAguaClima(dados, { treino }) : null;
  const horaAtt = dados?.atualizadoEm
    ? new Date(dados.atualizadoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    : '';
  const localLabel = ag.modoLocal === 'cidade' && ag.cidade?.nome
    ? `${ag.cidade.nome}${ag.cidade.uf ? ` · ${ag.cidade.uf}` : ''} (cidade fixa)`
    : (dados?.cidade ? `${dados.cidade} (automático)` : 'Localização automática');

  return `<div class="agua-clima-box">
    <div class="agua-clima-topo">
      <span>${ic('thermometer', 'p')} <b>Clima e suor estimado</b></span>
      <span class="mudo">${esc(localLabel)}${horaAtt ? ` · ${horaAtt}` : ''}</span>
    </div>
    ${calc ? `
      <div class="agua-clima-grid num">
        <div><span class="mudo">Temp. pico</span><b>${fmtNum(calc.tempC)} °C</b></div>
        <div><span class="mudo">Umidade</span><b>${calc.umidadePct}%</b></div>
        <div><span class="mudo">Sensação</span><b>${fmtNum(calc.indiceCalorC)} °C</b></div>
        <div><span class="mudo">Ajuste suor</span><b class="${calc.ajusteMl > 0 ? 'agua-clima-pos' : ''}">${calc.ajusteMl > 0 ? `+${fmtNum(calc.ajusteMl)} ml` : '0 ml'}</b></div>
      </div>
      <p class="mudo" style="margin:6px 0 0;font-size:var(--fs-13)">${esc(calc.rotuloFaixa)}${calc.extraTreinoCalorMl > 0 ? ` · inclui +${fmtNum(calc.extraTreinoCalorMl)} ml extras pelo treino no calor` : ''}.</p>
    ` : `
      <p class="mudo" style="margin:6px 0 0;font-size:var(--fs-13)">${ehHoje
        ? 'Ative sua localização automática (GPS) ou escolha sua cidade para ajustar a água de hoje pelo calor e pela umidade do ar.'
        : 'Sem registro de clima salvo para este dia.'}</p>
    `}
    ${ehHoje ? `<div class="agua-clima-acoes">
      <button type="button" class="btn peq suave" data-clima-gps>${ic('globe', 'p')} Usar localização</button>
      <button type="button" class="btn peq" data-clima-cidade>${ic('search', 'p')} Escolher cidade</button>
      ${dados || ag.cidade ? `<button type="button" class="btn peq" data-clima-atualizar aria-label="Atualizar clima agora">${ic('rotate-ccw', 'p')}</button>` : ''}
    </div>` : ''}
  </div>`;
}

function abrirSeletorCidade(aoEscolher) {
  const p = abrirFolha('Escolher cidade', `
    <p class="mudo" style="margin:0 0 8px;font-size:var(--fs-13)">Busque qualquer cidade para calcular a temperatura, a umidade e a perda estimada de suor do dia.</p>
    <div class="agua-cidade-busca">
      <input type="search" name="qCidade" placeholder="Ex.: São Paulo, Curitiba, Recife…" aria-label="Nome da cidade" autocomplete="off">
      <button type="button" class="btn prim peq" data-buscar-cidade>${ic('search', 'p')} Buscar</button>
    </div>
    <p class="erro" id="cid-erro" style="min-height:0;margin:6px 0"></p>
    <ul class="lista agua-cidades-lista" id="cid-res"></ul>
  `);

  const inp = p.querySelector('[name=qCidade]');
  const ul = p.querySelector('#cid-res');
  const erroEl = p.querySelector('#cid-erro');
  let resultados = [];

  const executarBusca = async () => {
    const q = inp.value.trim();
    erroEl.textContent = '';
    if (q.length < 2) { erroEl.textContent = 'Digite pelo menos 2 letras.'; return; }
    ul.innerHTML = '<li class="mudo" style="padding:10px 0">Buscando cidades…</li>';
    try {
      resultados = await buscarCidades(q);
      ul.innerHTML = resultados.length
        ? resultados.map((c, i) => `<li><button type="button" data-cid-idx="${i}">
            <span><b>${esc(c.nome)}</b><small class="mudo">${esc([c.uf, c.pais].filter(Boolean).join(' · '))}</small></span>
          </button></li>`).join('')
        : '<li class="mudo" style="padding:10px 0">Nenhuma cidade encontrada.</li>';
    } catch {
      ul.innerHTML = '';
      erroEl.textContent = 'Não consegui buscar cidades agora (verifique sua conexão).';
    }
  };

  p.querySelector('[data-buscar-cidade]').onclick = executarBusca;
  inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); executarBusca(); } };
  ul.onclick = async (e) => {
    const b = e.target.closest('[data-cid-idx]');
    if (!b) return;
    const cid = resultados[Number(b.dataset.cidIdx)];
    if (!cid) return;
    fecharFolha();
    await aoEscolher(cid);
  };
}

export async function render(el) {
  const minhaGer = ++gerRender;
  const vivo = () => minhaGer === gerRender && estado.abaRegistros === 'agua' && el.isConnected;
  const c = cfg();
  const ehHoje = data === chaveData();
  const [reg, peso, diaReg, workouts] = await Promise.all([
    db.get('water', data),
    pesoAtual().catch(() => 0),
    db.get('diary', data).catch(() => null),
    db.getAll('workouts').catch(() => []),
  ]);
  if (!vivo()) return;
  const waterReg = reg || { itens: [] };
  const treino = diaTeveTreino(diaReg, data, workouts);
  const ag = metaAguaAtual(estado.config, estado.perfil, peso, { treino, data });
  const total = totalAgua(waterReg);
  const pct = Math.min(100, (total / Math.max(1, ag.metaMl)) * 100);
  const copos = total / ag.copoMl;
  el.innerHTML = `
    <div class="card">
      <div class="linha" style="margin-bottom:8px">
        <button class="ico" data-dia="-1" aria-label="Dia anterior" style="flex:0 0 44px">‹</button>
        <b style="text-align:center">${ehHoje ? 'Hoje' : fmtData(data)}</b>
        <button class="ico" data-dia="1" aria-label="Próximo dia" style="flex:0 0 44px" ${data >= chaveData() ? 'disabled' : ''}>›</button></div>
      <p class="num" style="font-size:1.75rem;font-weight:700;margin:4px 0;text-align:center">${fmtNum(total)} <span class="mudo" style="font-size:1rem">/ ${fmtNum(ag.metaMl)} ml</span></p>
      <p class="mudo" style="text-align:center;margin:0 0 4px">${fmtNum(Math.round(copos * 10) / 10)} copo(s) de ${fmtNum(ag.copoMl)} ml</p>
      <p class="mudo" style="text-align:center;margin:0 0 10px;font-size:.82rem">${esc(ag.explicacao)}</p>
      <div class="barra"><div class="trilho" style="height:12px"><div class="enche" style="width:${pct}%;background:var(--agua)"></div></div></div>
      <div class="grade2" style="margin-top:10px">
        <button class="btn prim" data-add="${ag.copoMl}">+ 1 copo (${fmtNum(ag.copoMl)} ml)</button>
        <button class="btn" data-add="500">+ 500 ml</button>
        <button class="btn" data-livre>+ Outro valor</button>
        <button class="btn" data-desfazer ${waterReg.itens.length ? '' : 'disabled'}>Desfazer último</button>
      </div>
      ${htmlBlocoClima(ag, ehHoje, treino)}
    </div>
    <form class="card" id="fc" novalidate><h2 style="margin-bottom:8px">Ajustes</h2>
      <label class="linha-chave" style="margin-bottom:8px"><span>Meta automática (EFSA)<small>2,5 L H / 2,0 L M total, ~20% dos alimentos</small></span>
        <span class="chave"><input type="checkbox" name="usaEfsa" ${ag.modo === 'efsa' ? 'checked' : ''}><i></i></span></label>
      <label class="linha-chave" style="margin-bottom:8px"><span>Ajustar água pelo clima local<small>Soma suor estimado por temperatura e umidade do dia</small></span>
        <span class="chave"><input type="checkbox" name="climaAuto" ${ag.climaAuto ? 'checked' : ''}><i></i></span></label>
      <label class="linha-chave" style="margin-bottom:10px"><span>Dia quente manual (+400 ml)<small>Usado como reserva se o clima local estiver desligado ou offline</small></span>
        <span class="chave"><input type="checkbox" name="calor" ${ag.calor ? 'checked' : ''}><i></i></span></label>
      <div class="grade2">
        <label class="campo"><span>Tamanho do copo (ml)</span><input type="text" inputmode="numeric" name="copo" value="${ag.copoMl}"></label>
        <label class="campo"><span>Meta manual (ml)</span><input type="text" inputmode="numeric" name="meta" value="${c.metaMl}" ${ag.modo === 'efsa' ? 'disabled' : ''}></label>
      </div>
      <p class="erro" id="erro"></p><button class="btn bloco">Salvar ajustes</button></form>`;

  // Atualização silenciosa em segundo plano (inclusive se o cache de hoje passou de 2 h)
  if (ehHoje && ag.climaAuto) {
    const attAntes = ag.climaDados?.atualizadoEm || 0;
    atualizarClimaHoje(c, { interativo: false }).then((novo) => {
      if (novo && novo.atualizadoEm !== attAntes && vivo() && data === chaveData()) render(el);
    }).catch(() => {});
  }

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
    if ('climaGps' in b.dataset) {
      b.disabled = true;
      try {
        const cfgRasc = { ...cfg(), climaAuto: true, modoLocal: 'gps', cidade: null };
        const regClima = await atualizarClimaHoje(cfgRasc, { forcar: true, interativo: true });
        estado.config.agua = cfgRasc;
        await salvarConfig();
        aviso(regClima ? `Clima atualizado: ${regClima.cidade} (${Math.round(regClima.tempMaxC ?? regClima.tempAtualC)} °C · ${regClima.umidadePct}% UR)` : 'Localização ativada');
        if (vivo()) return render(el);
        return;
      } catch (err) {
        b.disabled = false;
        return aviso(err?.message || 'Não consegui obter sua localização.');
      }
    }
    if ('climaCidade' in b.dataset) {
      return abrirSeletorCidade(async (cid) => {
        estado.config.agua = { ...cfg(), climaAuto: true, modoLocal: 'cidade', cidade: cid };
        await salvarConfig();
        limparClimaCacheHoje();
        try {
          const regClima = await atualizarClimaHoje(estado.config.agua, { forcar: true, interativo: true });
          aviso(regClima ? `Clima de ${regClima.cidade}: ${Math.round(regClima.tempMaxC ?? regClima.tempAtualC)} °C · ${regClima.umidadePct}% UR` : `Cidade salva: ${cid.nome}`);
        } catch {
          aviso(`Cidade salva (${cid.nome}); clima será atualizado quando houver internet.`);
        }
        if (vivo()) render(el);
      });
    }
    if ('climaAtualizar' in b.dataset) {
      b.disabled = true;
      try {
        const regClima = await atualizarClimaHoje(cfg(), { forcar: true, interativo: true });
        aviso(regClima ? `Clima atualizado: ${regClima.cidade} (${Math.round(regClima.tempMaxC ?? regClima.tempAtualC)} °C · ${regClima.umidadePct}% UR)` : 'Não foi possível atualizar o clima agora.');
        if (vivo()) return render(el);
        return;
      } catch (err) {
        b.disabled = false;
        return aviso(err?.message || 'Não consegui atualizar o clima agora.');
      }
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
    const climaAuto = !!e.target.climaAuto.checked;
    const calor = !!e.target.calor.checked;
    if (!(copo >= 20 && copo <= 2000) || (!usaEfsa && !(meta >= 250 && meta <= 10000))) {
      $('#erro', el).textContent = 'Copo: 20–2000 ml; meta manual: 250–10000 ml.';
      return;
    }
    estado.config.agua = {
      ...c,
      copoMl: copo,
      metaMl: meta >= 250 ? meta : c.metaMl,
      modo: usaEfsa ? 'efsa' : 'manual',
      climaAuto,
      calor,
    };
    await salvarConfig();
    aviso('Ajustes de água salvos');
    render(el);
  };
}
