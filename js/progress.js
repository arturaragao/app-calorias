// progress.js — cálculos da tela Progresso (funções puras, testadas).
// dias: [{ data, tot: {kcal, prot, carb, gord, …}, meta: {kcal, prot, carb, gord} }] — só dias com algum item.

import { dataDeChave, diaSemana, somarDias, ehFeminino } from './utils.js';

/** Média móvel por calendário: média dos pontos dos últimos `n` dias (inclui o dia). pontos ordenados. */
export function mediaMovelDias(pontos, n = 7) {
  return pontos.map((p) => {
    const ini = somarDias(p.data, -(n - 1));
    const jan = pontos.filter((q) => q.data >= ini && q.data <= p.data);
    return jan.reduce((s, q) => s + q.y, 0) / jan.length;
  });
}

/** Segunda-feira da semana da data. */
export const inicioSemana = (chave) => somarDias(chave, -diaSemana(chave));

/** Médias semanais de kcal (só dias registrados) e meta média da semana. */
export function semanas(dias) {
  const g = new Map();
  for (const d of dias) {
    const s = inicioSemana(d.data);
    if (!g.has(s)) g.set(s, []);
    g.get(s).push(d);
  }
  return [...g.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([inicio, ds]) => ({
    inicio, n: ds.length,
    kcal: ds.reduce((s, d) => s + d.tot.kcal, 0) / ds.length,
    meta: ds.reduce((s, d) => s + d.meta.kcal, 0) / ds.length,
  }));
}

/** Aderência: % dos dias registrados com kcal dentro de ±tol da meta do dia. */
export function aderencia(dias, tol = 0.1) {
  if (!dias.length) return { pct: null, dentro: 0, total: 0, acima: 0, abaixo: 0 };
  let dentro = 0, acima = 0, abaixo = 0;
  for (const d of dias) {
    const r = d.tot.kcal / d.meta.kcal;
    if (r > 1 + tol) acima++; else if (r < 1 - tol) abaixo++; else dentro++;
  }
  return { pct: (dentro / dias.length) * 100, dentro, total: dias.length, acima, abaixo };
}

/** Médias diárias de consumo e de meta (P, C, G, kcal) e % das kcal de cada macro. */
export function mediasMacros(dias) {
  const ks = ['kcal', 'prot', 'carb', 'gord', 'fibra', 'sodio_mg'];
  const m = Object.fromEntries(ks.map((k) => [k, 0]));
  const mm = { kcal: 0, prot: 0, carb: 0, gord: 0 };
  for (const d of dias) {
    for (const k of ks) m[k] += d.tot[k] || 0;
    for (const k of Object.keys(mm)) mm[k] += d.meta[k] || 0;
  }
  const n = dias.length || 1;
  for (const k of ks) m[k] /= n;
  for (const k of Object.keys(mm)) mm[k] /= n;
  const kcalMacros = m.prot * 4 + m.carb * 4 + m.gord * 9;
  const pct = kcalMacros ? { prot: (m.prot * 400) / kcalMacros, carb: (m.carb * 400) / kcalMacros, gord: (m.gord * 900) / kcalMacros } : { prot: 0, carb: 0, gord: 0 };
  return { consumo: m, meta: mm, pct, n: dias.length };
}

/** Filtra por período (últimos n dias até `hoje`, inclusive). n = null → tudo. */
export function noPeriodo(itens, n, hoje) {
  if (!n) return itens;
  const ini = somarDias(hoje, -(n - 1));
  return itens.filter((x) => x.data >= ini && x.data <= hoje);
}

/**
 * Sequência de dias seguidos com registro, terminando hoje (ou ontem, se hoje ainda está vazio,
 * para não "quebrar" a sequência de manhã). datas: Set de 'AAAA-MM-DD'.
 */
export function sequencia(datas, hoje) {
  let d = datas.has(hoje) ? hoje : somarDias(hoje, -1);
  let n = 0;
  while (datas.has(d)) { n++; d = somarDias(d, -1); }
  return n;
}

export const diasEntre = (a, b) => Math.round((dataDeChave(b) - dataDeChave(a)) / 86400000);

// ---------- Tendência de peso (média móvel exponencial) ----------
// Método do "The Hacker's Diet" (J. Walker, 1991): tendência_t = tendência_{t-1} + 0,1 × (peso_t − tendência_{t-1}),
// calculada dia a dia; dias sem pesagem usam interpolação linear entre pesagens vizinhas.

/** pesos: [{data, kg}] ordenados. Devolve [{data, y, real}] para cada dia do 1º ao último registro. */
export function tendenciaPeso(pesos, alfa = 0.1) {
  if (!pesos.length) return [];
  const out = [];
  let t = pesos[0].kg;
  for (let i = 0; i < pesos.length; i++) {
    const a = pesos[i], b = pesos[i + 1];
    const n = b ? diasEntre(a.data, b.data) : 1;
    for (let k = 0; k < n; k++) {
      const kg = b ? a.kg + ((b.kg - a.kg) * k) / n : a.kg;
      if (out.length) t += alfa * (kg - t);
      out.push({ data: somarDias(a.data, k), y: t, real: k === 0 });
    }
  }
  return out;
}

/** Inclinação (por dia) da regressão linear de pontos [{data, y}]. */
export function inclinacao(pontos) {
  if (pontos.length < 2) return null;
  const x0 = pontos[0].data;
  const xs = pontos.map((p) => diasEntre(x0, p.data)), ys = pontos.map((p) => p.y);
  const mx = xs.reduce((s, x) => s + x, 0) / xs.length, my = ys.reduce((s, y) => s + y, 0) / ys.length;
  let num = 0, den = 0;
  xs.forEach((x, i) => { num += (x - mx) * (ys[i] - my); den += (x - mx) ** 2; });
  return den ? num / den : null;
}

/** Ritmo da tendência em kg/semana nos últimos `janela` dias (até `hoje`). null se < 7 dias de dados. */
export function ritmoSemanal(tend, hoje, janela = 28) {
  const t = noPeriodo(tend, janela, hoje);
  if (t.length < 7) return null;
  return inclinacao(t) * 7;
}

// ---------- Gasto real (TDEE adaptativo) ----------
// Balanço energético: gasto = consumo médio − Δreservas/dia. 1 kg de variação de peso ≈ 7700 kcal
// (Wishnofsky M., Am J Clin Nutr 1958;6:542-6: ~3500 kcal/lb). Usa a variação da TENDÊNCIA (não o peso cru)
// e só os dias com registro para o consumo (dias sem registro não entram na média).
export const KCAL_POR_KG = 7700;
export const TDEE_MIN_DIAS = 14;

/**
 * dias: [{data, tot:{kcal}, tags?, prontidao?}] (só dias com registro); tend: tendência diária.
 * Retorna null se faltam dados, ou { tdee, mediaKcal, deltaKg, periodo, registrados, cobertura, confianca, pausado, motivoPausa, diasParaRetomar, oscilacaoHidrica, motivoOscilacao }.
 */
export function tdeeAdaptativo(dias, tend, hoje, janela = 28, opts = {}) {
  const t = noPeriodo(tend, janela, hoje);
  if (t.length < TDEE_MIN_DIAS) return null;
  const ini = t[0].data, fim = t.at(-1).data;
  const ds = dias.filter((d) => d.data >= ini && d.data <= fim);
  const periodo = diasEntre(ini, fim) + 1;
  if (ds.length < Math.max(10, periodo * 0.5)) return null;
  const mediaKcal = ds.reduce((s, d) => s + d.tot.kcal, 0) / ds.length;
  const deltaKg = t.at(-1).y - t[0].y;
  const tdee = mediaKcal - (deltaKg * KCAL_POR_KG) / periodo;
  const cobertura = ds.length / periodo;

  // Resiliência MacroFactor V3: pausa após lacuna recente (>=4 dias sem registro nos últimos 10 dias fechados) até retomar 3 dias válidos.
  const datasComReg = new Set(dias.filter((d) => (d.tot?.kcal || 0) > 0).map((d) => d.data));
  let maxGap = 0, curGap = 0;
  for (let i = 10; i >= 1; i--) {
    const dt = somarDias(hoje, -i);
    if (datasComReg.has(dt)) { curGap = 0; }
    else { curGap++; if (curGap > maxGap) maxGap = curGap; }
  }
  let diasRetomada = 0;
  for (let i = 0; i <= 3 && diasRetomada < 3; i++) {
    const dt = somarDias(hoje, -i);
    if (datasComReg.has(dt)) diasRetomada++;
    else if (i === 0) continue; // hoje ainda pode estar em aberto
    else break;
  }
  const pausado = maxGap >= 4 && diasRetomada < 3;
  const motivoPausa = pausado ? 'lacuna' : null;
  const diasParaRetomar = pausado ? Math.max(1, 3 - diasRetomada) : 0;

  // Oscilação hídrica aguda: últimos 5 dias com plantão (ou fase menstrual/lútea, somente para perfil feminino).
  const permiteCiclo = opts?.sexo === undefined ? true : ehFeminino(opts.sexo);
  const retencaoSet = !permiteCiclo ? new Set() : (opts?.retencaoDatas instanceof Set ? opts.retencaoDatas : new Set(opts?.retencaoDatas || []));
  const plantaoSet = opts?.plantaoDatas instanceof Set ? opts.plantaoDatas : new Set(opts?.plantaoDatas || []);
  const iniOsc = somarDias(hoje, -4);
  let temPlantao = false, temCiclo = false;
  for (const dt of plantaoSet) if (dt >= iniOsc && dt <= hoje) temPlantao = true;
  if (permiteCiclo) for (const dt of retencaoSet) if (dt >= iniOsc && dt <= hoje) temCiclo = true;
  for (const d of dias) {
    if (!d?.data || d.data < iniOsc || d.data > hoje) continue;
    if (d.tags?.includes('plantao') || d.prontidao?.plantao) temPlantao = true;
    if (permiteCiclo) {
      const ciclo = d.prontidao?.ciclo;
      if (ciclo === 'menstrual' || ciclo === 'lutea') temCiclo = true;
    }
  }
  const oscilacaoHidrica = temPlantao || temCiclo;
  const motivoOscilacao = temCiclo && temPlantao ? 'ciclo_e_plantao' : temCiclo ? 'ciclo' : temPlantao ? 'plantao' : null;

  let confianca = cobertura >= 0.85 && periodo >= 21 ? 'alta' : cobertura >= 0.7 ? 'média' : 'baixa';
  if (pausado || oscilacaoHidrica) confianca = 'baixa';
  return {
    tdee, mediaKcal, deltaKg, periodo, registrados: ds.length, cobertura, confianca, ini, fim,
    pausado, motivoPausa, diasParaRetomar, oscilacaoHidrica, motivoOscilacao,
  };
}

/** Saldo semanal ("banco da semana"): acumula consumo x meta de seg até dataRef (<= hoje) e calcula saldo de kcal e proteína. */
export function saldoSemanal(diariosSemana = [], metaFn, dataRef, { hoje = dataRef } = {}) {
  const ini = inicioSemana(dataRef);
  const fim = somarDias(ini, 6);
  const lim = dataRef <= hoje ? dataRef : hoje;
  const mapa = new Map((diariosSemana || []).filter((d) => d?.data).map((d) => [d.data, d]));
  let diasRegistrados = 0, kcalMetaAcum = 0, kcalConsAcum = 0, protMetaAcum = 0, protConsAcum = 0;
  for (let i = 0; i < 7; i++) {
    const dt = somarDias(ini, i);
    if (dt > lim) break;
    const d = mapa.get(dt);
    if (!d) continue;
    const tot = d.tot || Object.values(d.refeicoes || {}).flat().reduce((acc, it) => {
      if (!it || it.planejado) return acc;
      acc.kcal += Number(it.n?.kcal) || 0;
      acc.prot += Number(it.n?.prot) || 0;
      return acc;
    }, { kcal: 0, prot: 0 });
    if (!(tot.kcal > 0)) continue;
    const meta = typeof metaFn === 'function' ? metaFn(dt, d) : (metaFn || { kcal: 0, prot: 0 });
    kcalConsAcum += Number(tot.kcal) || 0;
    kcalMetaAcum += Number(meta?.kcal) || 0;
    protConsAcum += Number(tot.prot) || 0;
    protMetaAcum += Number(meta?.prot) || 0;
    diasRegistrados++;
  }
  const kcalSaldo = Math.round(kcalMetaAcum - kcalConsAcum);
  const protSaldo = Math.round((protConsAcum - protMetaAcum) * 10) / 10;
  const diasRestantes = Math.max(0, Math.min(6, diasEntre(dataRef, fim)));
  const ajusteDiarioRestante = diasRestantes > 0 ? Math.round(kcalSaldo / diasRestantes) : 0;
  return {
    ini, fim, diasRegistrados, diasRestantes,
    kcalMetaAcum: Math.round(kcalMetaAcum), kcalConsAcum: Math.round(kcalConsAcum), kcalSaldo,
    protMetaAcum: Math.round(protMetaAcum * 10) / 10, protConsAcum: Math.round(protConsAcum * 10) / 10, protSaldo,
    ajusteDiarioRestante,
  };
}

/** Meta sugerida a partir do gasto real: gasto + ajuste do objetivo (arredondada a 10), respeitando o piso. */
export function metaSugerida(tdee, ajuste, piso) {
  return Math.max(piso, Math.round((tdee + ajuste) / 10) * 10);
}

/** Interpola linearmente uma série esparsa [{data, y}] preenchendo dias ausentes (marca real: true/false). */
export function interpolarLinear(pontos) {
  if (!pontos.length) return [];
  const ord = [...pontos].sort((a, b) => (a.data < b.data ? -1 : 1));
  const out = [];
  for (let i = 0; i < ord.length; i++) {
    const a = ord[i], b = ord[i + 1];
    const n = b ? diasEntre(a.data, b.data) : 1;
    if (n <= 0) continue;
    for (let k = 0; k < n; k++) {
      const y = b ? a.y + ((b.y - a.y) * k) / n : a.y;
      out.push({ data: somarDias(a.data, k), y, real: k === 0 });
    }
  }
  return out;
}

/**
 * Mudanças em janelas curtas (ex.: 3, 7 e 14 dias) sobre uma série ordenada [{data, y, ...}].
 * Devolve [{ dias, delta, pct, pontos, inicio, fim }] ou null no item sem base na janela.
 */
export function mudancasJanela(serie, janelas = [3, 7, 14], hoje = null) {
  if (!serie?.length) return janelas.map((d) => ({ dias: d, delta: null, pct: null, pontos: [], inicio: null, fim: null }));
  const ult = hoje ? ([...serie].reverse().find((p) => p.data <= hoje) || serie.at(-1)) : serie.at(-1);
  return janelas.map((n) => {
    const corte = somarDias(ult.data, -n);
    const jan = serie.filter((p) => p.data >= corte && p.data <= ult.data);
    if (jan.length < 2) return { dias: n, delta: null, pct: null, pontos: jan, inicio: jan[0]?.data || null, fim: ult.data };
    const ini = jan[0], fim = jan.at(-1);
    const delta = fim.y - ini.y;
    const pct = ini.y ? (delta / ini.y) * 100 : null;
    return { dias: n, delta, pct, pontos: jan, inicio: ini.data, fim: fim.data };
  });
}

/**
 * Série histórica diária de gasto estimado (TDEE) com faixa de variação/confiança ao redor.
 * dias: [{data, tot:{kcal}}]; tend: tendência diária do peso.
 * Devolve [{ data, y, low, high, spread, confianca, cobertura }].
 */
export function serieGastoDiario(dias, tend, hoje, { maxDias = 180, janela = 28 } = {}) {
  if (!dias?.length || !tend?.length) return [];
  const dataInicio = somarDias(hoje, -maxDias + 1);
  const datas = tend.map((p) => p.data).filter((d) => d >= dataInicio && d <= hoje);
  // v47: janelas por busca binária em cópias ordenadas (antes cada dia filtrava as listas inteiras: O(dias × histórico),
  // ~300 ms na aba Corpo com CPU de celular). O resultado é o mesmo: tdeeAdaptativo recebe só a fatia da janela.
  const porData = (a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0);
  const tOrd = [...tend].sort(porData), dOrd = [...dias].sort(porData);
  const primeiro = (arr, d) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m].data < d) lo = m + 1; else hi = m; } return lo; };
  const fatia = (arr, de, ate) => arr.slice(primeiro(arr, de), primeiro(arr, somarDias(ate, 1)));
  const out = [];
  for (const data of datas) {
    const de = somarDias(data, -(janela - 1));
    const g = tdeeAdaptativo(fatia(dOrd, de, data), fatia(tOrd, de, data), data, janela);
    if (!g) continue;
    // Faixa de variação honesta: combina incerteza de cobertura + volatilidade recente de kcal
    const janD = fatia(dOrd, g.ini, g.fim);   // mesma janela de antes, por busca binária (não varre o histórico a cada dia)
    const med = g.mediaKcal;
    const desvioKcal = janD.length > 2
      ? Math.sqrt(janD.reduce((s, d) => s + (d.tot.kcal - med) ** 2, 0) / janD.length)
      : 180;
    const spreadCobertura = (1 - Math.min(1, g.cobertura)) * 180;
    const spread = Math.round(Math.max(35, Math.min(240, 35 + spreadCobertura + desvioKcal * 0.14)));
    out.push({
      data, y: Math.round(g.tdee),
      low: Math.round(g.tdee - spread),
      high: Math.round(g.tdee + spread),
      spread, confianca: g.confianca, cobertura: g.cobertura,
    });
  }
  return out;
}

// ---------- Peso-alvo e projeção ----------

/** Data estimada para atingir `alvo` no ritmo atual (kg/semana). null se o ritmo vai na direção errada ou é lento demais. */
export function projecao(atual, alvo, ritmoKgSem, hoje, maxSemanas = 104) {
  const falta = alvo - atual;
  if (Math.abs(falta) < 0.05) return { atingido: true };
  if (!ritmoKgSem || Math.sign(ritmoKgSem) !== Math.sign(falta) || Math.abs(ritmoKgSem) < 0.02) return null;
  const semanas = falta / ritmoKgSem;
  if (semanas > maxSemanas) return null;
  return { atingido: false, semanas, data: somarDias(hoje, Math.round(semanas * 7)) };
}

/** Fração do caminho percorrido de `inicio` até `alvo` (0–1). */
export function fracaoAlvo(inicio, atual, alvo) {
  if (inicio === alvo) return 1;
  return Math.max(0, Math.min(1, (inicio - atual) / (inicio - alvo)));
}

// ---------- Comparação entre períodos ----------

/** Médias do período de n dias até `hoje` e do período anterior de mesmo tamanho: { kcal:[atual, anterior], prot:[…] }. */
export function compararPeriodos(dias, n, hoje) {
  const atual = noPeriodo(dias, n, hoje), ant = noPeriodo(dias, n, somarDias(hoje, -n));
  const med = (l, k) => (l.length ? l.reduce((s, d) => s + d.tot[k], 0) / l.length : null);
  return { kcal: [med(atual, 'kcal'), med(ant, 'kcal')], prot: [med(atual, 'prot'), med(ant, 'prot')], n: [atual.length, ant.length] };
}

// ---------- Relatório semanal ----------

/** Resumo da semana que começa em `inicio` (segunda). tend: tendência diária do peso. */
export function relatorioSemana(dias, tend, inicio, tol = 0.1) {
  const fim = somarDias(inicio, 6);
  const ds = dias.filter((d) => d.data >= inicio && d.data <= fim);
  const tw = tend.filter((p) => p.data >= somarDias(inicio, -1) && p.data <= fim);
  const dif = (d) => d.tot.kcal - d.meta.kcal;
  const ordenados = [...ds].sort((a, b) => Math.abs(dif(a)) - Math.abs(dif(b)));
  return {
    inicio, fim, registrados: ds.length, aderencia: aderencia(ds, tol), medias: mediasMacros(ds),
    deltaPeso: tw.length >= 2 ? tw.at(-1).y - tw[0].y : null,
    pesoFim: tw.length ? tw.at(-1).y : null,
    melhor: ordenados[0] || null, pior: ordenados.length > 1 ? ordenados.at(-1) : null,
  };
}

// ---------- Calendário de aderência ----------

/** Situação de um dia: 'meta' (±tol), 'acima', 'abaixo' ou null (sem registro). */
export function situacaoDia(d, tol = 0.1) {
  if (!d || !d.meta.kcal) return null;
  const r = d.tot.kcal / d.meta.kcal;
  return r > 1 + tol ? 'acima' : r < 1 - tol ? 'abaixo' : 'meta';
}

/** Grade do mês (semanas começando na segunda). Células fora do mês = null. mes: 1–12. */
export function gradeMes(ano, mes) {
  const pad = (n) => String(n).padStart(2, '0');
  const primeiro = `${ano}-${pad(mes)}-01`;
  const nDias = new Date(ano, mes, 0).getDate();
  const celulas = Array(diaSemana(primeiro)).fill(null);
  for (let i = 1; i <= nDias; i++) celulas.push(`${ano}-${pad(mes)}-${pad(i)}`);
  while (celulas.length % 7) celulas.push(null);
  return celulas;
}

// ---------- Proteína por refeição ----------

/** Média de proteína por refeição, considerando só os dias em que a refeição teve itens. [{id, nome, prot, dias}] */
export function proteinaPorRefeicao(diarios, nomesRef = {}) {
  const m = new Map();
  for (const d of diarios) {
    for (const [refId, itens] of Object.entries(d.refeicoes)) {
      if (!itens.length) continue;
      const r = m.get(refId) || { id: refId, nome: nomesRef[refId] || d.nomes?.[refId] || refId, soma: 0, dias: 0 };
      r.soma += itens.reduce((s, it) => s + (it.n.prot || 0), 0); r.dias++;
      m.set(refId, r);
    }
  }
  return [...m.values()].map(({ soma, ...r }) => ({ ...r, prot: soma / r.dias }));
}

// ---------- Anotações do dia ----------

/** Dias com etiquetas ou nota no intervalo, em ordem. diarios: objetos do diário. */
export function anotacoesEntre(diarios, ini, fim) {
  return diarios.filter((d) => d.data >= ini && d.data <= fim && (d.tags?.length || d.nota))
    .sort((a, b) => (a.data < b.data ? -1 : 1)).map((d) => ({ data: d.data, tags: d.tags || [], nota: d.nota || '' }));
}

// ---------- De onde vêm as calorias ----------

const nomeBase = (nome) => (nome || '').replace(/\s*\(≈.*\)$/, '');

/**
 * diarios: objetos do diário ({data, nomes, refeicoes:{refId:[itens]}}).
 * Devolve médias diárias: { porRefeicao: [{id, nome, kcal, pct}], topKcal, topProt: [{nome, kcal, prot, vezes, pct}], dias }.
 * Itens agrupados por alimento (ou pelo nome, na adição rápida, sem o "(≈ g)").
 */
export function origemCalorias(diarios, nomesRef = {}) {
  const porRef = new Map(), porAlim = new Map();
  let total = 0;
  for (const d of diarios) {
    for (const [refId, itens] of Object.entries(d.refeicoes)) {
      for (const it of itens) {
        const k = it.n.kcal || 0;
        total += k;
        const r = porRef.get(refId) || { id: refId, nome: nomesRef[refId] || d.nomes?.[refId] || refId, kcal: 0 };
        r.kcal += k; porRef.set(refId, r);
        const chave = it.foodId || 'rap:' + nomeBase(it.nome).toLowerCase();
        const a = porAlim.get(chave) || { nome: nomeBase(it.nome), kcal: 0, prot: 0, vezes: 0 };
        a.kcal += k; a.prot += it.n.prot || 0; a.vezes++;
        porAlim.set(chave, a);
      }
    }
  }
  const n = diarios.length || 1;
  const porRefeicao = [...porRef.values()].map((r) => ({ ...r, pct: total ? (r.kcal / total) * 100 : 0, kcal: r.kcal / n }))
    .sort((a, b) => b.kcal - a.kcal);
  const alims = [...porAlim.values()].map((a) => ({ ...a, pct: total ? (a.kcal * 100) / total : 0, kcal: a.kcal / n, prot: a.prot / n }));
  return {
    porRefeicao, dias: diarios.length,
    topKcal: [...alims].sort((a, b) => b.kcal - a.kcal).slice(0, 10),
    topProt: [...alims].sort((a, b) => b.prot - a.prot).slice(0, 10),
  };
}

// ---------- Onboarding: projeção até o peso-alvo ----------

/** Semanas e data para ir de `peso` a `alvo` no ritmo (kg/semana). null se não faz sentido. */
export function projecaoInicial(peso, alvo, objetivo, ritmo, hoje) {
  if (!(alvo > 0) || !(ritmo > 0) || objetivo === 'manter') return null;
  const dif = alvo - peso;
  if ((objetivo === 'perder' && dif >= 0) || (objetivo === 'ganhar' && dif <= 0)) return null;
  const semanas = Math.abs(dif) / ritmo;
  return semanas > 156 ? null : { semanas, data: somarDias(hoje, Math.round(semanas * 7)) };
}
