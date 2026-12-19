// nutri-plus.js — lógica pura da Nutrição 2.0:
// despensa/geladeira, análise de saúde e micronutrientes (7d/30d), compras inteligentes,
// gerador offline de refeições com o que há em casa e memória de porções corrigidas na foto.

import { MICROS, refMicro, somarMicros } from './micros.js';
import { qualidadeDia, alimentosRicos } from './nutricao.js';
import { normalizar } from './utils.js';

export const CATEGORIAS_DESPENSA = [
  'Proteínas',
  'Carboidratos',
  'Hortifrúti',
  'Laticínios',
  'Gorduras e temperos',
  'Outros',
];

export const STATUS_DESPENSA = ['tem', 'acabando', 'acabou'];
export const STATUS_ROTULO = { tem: 'Tenho', acabando: 'Acabando', acabou: 'Acabou' };
export const proximoStatus = (atual) => STATUS_DESPENSA[(STATUS_DESPENSA.indexOf(atual) + 1) % STATUS_DESPENSA.length];

const limparNome = (s) => normalizar(String(s || ''));

/** Deduz categoria de despensa a partir do grupo da tabela ou nome do alimento. */
export function inferirCategoriaDespensa(nome = '', grupo = '') {
  const txt = limparNome(`${nome} ${grupo}`);
  if (/(carne|frango|peixe|ovo|atum|sardinha|camarao|suino|bovino|whey|tofu|leguminos|feijao|lentilha|grao)/.test(txt)) return 'Proteínas';
  if (/(leite|iogurte|queijo|requeijao|ricota|cottage|kefir|latic)/.test(txt)) return 'Laticínios';
  if (/(fruta|banana|maca|laranja|mamao|melancia|uva|abacate|verdura|legume|brocolis|espinafre|alface|tomate|cenoura|abobrinha|pepino|cebola|alho|hortali)/.test(txt)) return 'Hortifrúti';
  if (/(arroz|aveia|pao|massa|macarrao|batata|mandioca|inhame|tapioca|cuscuz|farinha|cereal|milho|granola)/.test(txt)) return 'Carboidratos';
  if (/(azeite|oleo|manteiga|castanha|amendoim|nozes|semente|chia|linhaca|tempero|sal|pimenta|gordura)/.test(txt)) return 'Gorduras e temperos';
  return 'Outros';
}

// ---------- Memória de porções (estilo Caloriemate) ----------

export function chavePorcao(nomeOuId) {
  return limparNome(nomeOuId).slice(0, 60);
}

/** Atualiza média móvel exponencial (0,7 anterior + 0,3 novo) da porção habitual em gramas. */
export function atualizarPorcaoAprendida(mapa = {}, chave, gramas) {
  const k = chavePorcao(chave);
  const g = Number(gramas);
  if (!k || !(g >= 1 && g <= 2000)) return { ...(mapa || {}) };
  const atual = mapa?.[k];
  const novoG = atual?.g ? Math.round((atual.g * 0.7 + g * 0.3) * 10) / 10 : Math.round(g * 10) / 10;
  return { ...(mapa || {}), [k]: { g: novoG, vezes: (atual?.vezes || 0) + 1 } };
}

export function consultarPorcaoAprendida(mapa = {}, chave) {
  const k = chavePorcao(chave);
  const hit = k ? mapa?.[k] : null;
  return hit && hit.g > 0 ? hit : null;
}

// ---------- Análise de saúde / Nutricionista (7d ou 30d) ----------

const somaItensDia = (d) => Object.values(d?.refeicoes || {}).flat().filter((i) => !i.planejado);

function totaisBasicos(itens) {
  const tot = { kcal: 0, prot: 0, carb: 0, gord: 0, fibra: 0, sodio_mg: 0 };
  for (const it of itens) {
    tot.kcal += it.n?.kcal || 0;
    tot.prot += it.n?.prot || 0;
    tot.carb += it.n?.carb || 0;
    tot.gord += it.n?.gord || 0;
    tot.fibra += it.n?.fibra || 0;
    tot.sodio_mg += it.n?.sodio_mg || 0;
  }
  return tot;
}

/**
 * Gera análise completa do período para a sub-aba Nutricionista (0 tokens).
 * diarios: [{ data, refeicoes }], waters: [[data, { itens: [{ ml }] }]], metaFn(data) -> meta.
 */
export function analisarSaudePeriodo(diarios = [], waters = [], metaFn, { sexo = 'M', idade = 30, peso = 0 } = {}) {
  const comItens = diarios.map((d) => ({ data: d.data, refeicoes: d.refeicoes || {}, itens: somaItensDia(d) })).filter((d) => d.itens.length > 0);
  const nDias = comItens.length;
  if (!nDias) {
    return {
      nDias: 0, qualidadeMedia: null, razaoKNa: null, fibraPor1000: 0, pctProtRef: null, aguaMediaMl: 0,
      micros: [], lacunas: [], topAlimentos: [], dicas: ['Registre suas refeições por alguns dias para liberar a análise nutricional.'],
    };
  }

  let somaNota = 0, nNotas = 0, somaKcal = 0, somaFibra = 0, somaSodio = 0, somaProt = 0;
  let refsPrincipais = 0, refsNaMetaProt = 0;
  const freqMap = new Map();
  const todosItens = [];
  const alvoProtRef = peso > 0 ? peso * 0.4 : 25;

  for (const d of comItens) {
    const tot = totaisBasicos(d.itens);
    const meta = typeof metaFn === 'function' ? metaFn(d.data) : (metaFn || { kcal: 2000, prot: 150, fibra: 28, sodio: 2000 });
    const q = qualidadeDia(tot, meta, d.itens, { sexo, idade });
    if (q) { somaNota += q.nota; nNotas += 1; }
    somaKcal += tot.kcal; somaFibra += tot.fibra; somaSodio += tot.sodio_mg; somaProt += tot.prot;
    todosItens.push(...d.itens);

    for (const [refId, lista] of Object.entries(d.refeicoes)) {
      if (!['cafe', 'almoco', 'jantar'].includes(refId)) continue;
      const validos = (lista || []).filter((i) => !i.planejado);
      if (!validos.length) continue;
      refsPrincipais += 1;
      const pRef = validos.reduce((s, i) => s + (i.n?.prot || 0), 0);
      if (pRef >= alvoProtRef) refsNaMetaProt += 1;
    }

    for (const it of d.itens) {
      const k = it.foodId || limparNome(it.nome);
      const cur = freqMap.get(k) || { id: it.foodId, nome: String(it.nome || '').split(',')[0].trim(), vezes: 0, kcal: 0 };
      cur.vezes += 1; cur.kcal += it.n?.kcal || 0;
      freqMap.set(k, cur);
    }
  }

  const { tot: micTot, cobertura } = somarMicros(todosItens);
  const micros = MICROS.filter((m) => refMicro(m, sexo, idade)).map((m) => {
    const ref = refMicro(m, sexo, idade);
    const media = micTot[m[0]] / nDias;
    const pct = ref > 0 ? Math.round((media / ref) * 100) : 0;
    return { campo: m[0], nome: m[1], un: m[2], media: Math.round(media * 100) / 100, ref, pct, status: pct < 75 ? 'baixo' : 'ok' };
  }).sort((a, b) => a.pct - b.pct);

  const lacunas = cobertura >= 0.3 ? micros.filter((m) => m.pct < 80).slice(0, 3) : [];
  const potMedio = (micTot.potassio_mg || 0) / nDias;
  const sodMedio = somaSodio / nDias;
  const razaoKNa = sodMedio > 0 && cobertura > 0 ? Math.round((potMedio / sodMedio) * 100) / 100 : null;
  const fibraPor1000 = somaKcal > 0 ? Math.round(((somaFibra / somaKcal) * 1000) * 10) / 10 : 0;
  const pctProtRef = refsPrincipais > 0 ? Math.round((refsNaMetaProt / refsPrincipais) * 100) : null;

  const datasSet = new Set(comItens.map((d) => d.data));
  let somaAgua = 0, diasAgua = 0;
  for (const [dt, w] of waters || []) {
    if (!datasSet.has(dt)) continue;
    const ml = (w?.itens || []).reduce((s, x) => s + (Number(x.ml) || 0), 0);
    if (ml > 0) { somaAgua += ml; diasAgua += 1; }
  }
  const aguaMediaMl = diasAgua > 0 ? Math.round(somaAgua / diasAgua) : 0;

  const topAlimentos = [...freqMap.values()].sort((a, b) => (b.vezes - a.vezes) || (b.kcal - a.kcal)).slice(0, 6)
    .map((x) => ({ ...x, kcalDia: Math.round(x.kcal / nDias) }));

  // Dicas educativas automáticas (fatos numéricos do próprio período)
  const dicas = [];
  if (fibraPor1000 < 14) dicas.push(`Fibra em ${fibraPor1000.toLocaleString('pt-BR')} g por 1.000 kcal (ideal ≥ 14 g). Incluir aveia, feijão ou frutas com casca ajuda rápido.`);
  if (razaoKNa != null && razaoKNa < 1.5) dicas.push(`Razão potássio/sódio em ${razaoKNa.toLocaleString('pt-BR')} (ideal ≥ 1,5). Reduzir embutidos/temperos prontos e somar banana, abacate ou batata equilibra.`);
  if (pctProtRef != null && pctProtRef < 65) dicas.push(`Só ${pctProtRef}% das refeições principais atingiram ~${Math.round(alvoProtRef)} g de proteína. Distribuir melhor melhora saciedade e síntese muscular.`);
  if (aguaMediaMl > 0 && aguaMediaMl < Math.max(2000, peso * 30)) dicas.push(`Hidratação média em ${(aguaMediaMl / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} L/dia. Meta sugerida: ~${(Math.max(2000, peso * 35) / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} L/dia.`);
  if (cobertura >= 0.4 && lacunas.length) dicas.push(`Maiores lacunas do período: ${lacunas.map((l) => `${l.nome} (${l.pct}%)`).join(', ')}. Veja sugestões na aba Compras.`);
  if (!dicas.length) dicas.push('Excelente equilíbrio geral no período! Mantenha a variedade de frutas, vegetais e fontes proteicas.');

  return {
    nDias,
    cobertura,
    qualidadeMedia: nNotas > 0 ? Math.round(somaNota / nNotas) : null,
    kcalMedia: Math.round(somaKcal / nDias),
    protMedia: Math.round(somaProt / nDias),
    fibraMedia: Math.round((somaFibra / nDias) * 10) / 10,
    sodioMedio: Math.round(sodMedio),
    razaoKNa,
    fibraPor1000,
    pctProtRef,
    aguaMediaMl,
    micros,
    lacunas,
    topAlimentos,
    dicas,
  };
}

// ---------- Compras inteligentes ----------

/**
 * Une itens da despensa que estão acabando/acabou + sugestões ricas da TACO/TBCA para os déficits da semana
 * (sem repetir o que já está marcado como "tem" na despensa).
 */
export function sugerirComprasInteligentes(itensDespensa = [], lacunasMicros = [], foods = [], preferidos = new Set()) {
  const faltando = (itensDespensa || []).filter((i) => i.status === 'acabando' || i.status === 'acabou')
    .sort((a, b) => (a.status === 'acabou' ? -1 : 1) - (b.status === 'acabou' ? -1 : 1));
  const nomesEmCasa = new Set((itensDespensa || []).filter((i) => i.status === 'tem').map((i) => limparNome(i.nome)));

  const tacoFoods = (foods || []).filter((f) => f.fonte !== 'TBCA');
  const vistos = new Set();
  const sugeridosSaude = [];
  for (const lac of (lacunasMicros || []).slice(0, 3)) {
    const r = alimentosRicos(lac.campo, tacoFoods, preferidos, 2);
    for (const item of [...r.seus, ...r.outros].slice(0, 2)) {
      const nChave = limparNome(item.f.nome.split(',')[0]);
      if (vistos.has(item.f.id) || nomesEmCasa.has(nChave) || nomesEmCasa.has(limparNome(item.f.nome))) continue;
      vistos.add(item.f.id);
      sugeridosSaude.push({
        id: item.f.id,
        nome: item.f.nome,
        motivo: `Rico em ${lac.nome} (${Math.round(item.por100g)} ${lac.un}/100 g)`,
        categoria: inferirCategoriaDespensa(item.f.nome, item.f.grupo),
        nutriente: lac.nome,
      });
    }
  }
  return { faltando, sugeridosSaude: sugeridosSaude.slice(0, 6) };
}

// ---------- Gerador offline de refeições com a despensa ----------

/**
 * Gera até `n` sugestões rápidas usando APENAS itens marcados como "tem" na despensa
 * que existam na base (por foodId ou casamento por nome), ajustando gramas para caber no saldo do dia.
 */
export function sugerirRefeicoesDespensa(restante = {}, itensDespensa = [], foods = [], { n = 3 } = {}) {
  const rawKcal = Number(restante.kcal);
  const rawProt = Number(restante.prot);
  const kcalAlvo = Number.isFinite(rawKcal) && rawKcal > 0 ? Math.max(180, Math.min(900, rawKcal)) : (rawKcal === 0 ? 180 : 500);
  const protAlvo = Number.isFinite(rawProt) && rawProt > 0 ? Math.max(12, Math.min(60, rawProt)) : (rawProt === 0 ? 12 : 35);
  const byId = new Map((foods || []).map((f) => [f.id, f]));
  const emCasa = (itensDespensa || []).filter((i) => i.status === 'tem');
  const resolvidos = [];
  for (const it of emCasa) {
    let f = it.foodId ? byId.get(it.foodId) : null;
    if (!f) {
      const q = limparNome(it.nome);
      if (q.length >= 2) {
        f = (foods || []).find((x) => x.fonte !== 'TBCA' && limparNome(x.nome).includes(q))
          || (foods || []).find((x) => limparNome(x.nome).includes(q));
      }
    }
    if (f && f.kcal > 0) resolvidos.push({ item: it, food: f });
  }
  if (!resolvidos.length) return [];

  const protFontes = resolvidos.filter((r) => (r.food.prot || 0) >= 10).sort((a, b) => (b.food.prot / b.food.kcal) - (a.food.prot / a.food.kcal));
  const carbFontes = resolvidos.filter((r) => (r.food.carb || 0) >= 12 && (r.food.prot || 0) < 15);
  const vegFontes = resolvidos.filter((r) => r.food.kcal <= 80 && (r.food.fibra || 0) >= 1);

  const sugestoes = [];
  const calc = (food, g) => {
    const gr = Math.max(10, Math.round(g / 5) * 5);
    const f = gr / 100;
    return {
      food,
      g: gr,
      kcal: Math.round((food.kcal || 0) * f),
      prot: Math.round((food.prot || 0) * f * 10) / 10,
      carb: Math.round((food.carb || 0) * f * 10) / 10,
      gord: Math.round((food.gord || 0) * f * 10) / 10,
    };
  };

  for (let i = 0; i < Math.min(n, Math.max(1, protFontes.length)); i++) {
    const p = protFontes[i];
    const c = carbFontes.length ? carbFontes[i % carbFontes.length] : null;
    const v = vegFontes.length ? vegFontes[i % vegFontes.length] : null;
    const itens = [];
    if (p) {
      const gP = Math.min(250, Math.max(60, ((protAlvo * 0.85) / (p.food.prot || 15)) * 100));
      itens.push(calc(p.food, gP));
    }
    const kcalUsada = itens.reduce((s, x) => s + x.kcal, 0);
    if (c && c.food.id !== p?.food.id) {
      const sobra = Math.max(80, kcalAlvo - kcalUsada - (v ? 40 : 0));
      const gC = Math.min(260, Math.max(40, (sobra / (c.food.kcal || 120)) * 100));
      itens.push(calc(c.food, gC));
    }
    if (v && !itens.some((x) => x.food.id === v.food.id)) itens.push(calc(v.food, 100));
    if (!itens.length) continue;
    sugestoes.push({
      titulo: itens.map((x) => x.food.nome.split(',')[0]).join(' + '),
      origem: 'offline',
      itens,
      totais: {
        kcal: itens.reduce((s, x) => s + x.kcal, 0),
        prot: Math.round(itens.reduce((s, x) => s + x.prot, 0) * 10) / 10,
        carb: Math.round(itens.reduce((s, x) => s + x.carb, 0) * 10) / 10,
        gord: Math.round(itens.reduce((s, x) => s + x.gord, 0) * 10) / 10,
      },
    });
  }
  return sugestoes;
}

// ---------- Recursos PRO estilo Cronometer Gold ----------

/**
 * Medidores de razões interdependentes com zona ótima e posição 0–100.
 * Referências de referência: K:Na (2–10:1), Ca:Mg (1,7–2,8:1), Proteína/100 kcal (≥ 7,5 g), Fibra/1.000 kcal (≥ 14 g).
 */
export function calcularRazoesClinicas(analise) {
  if (!analise || !analise.nDias) return [];
  const porCampo = new Map((analise.micros || []).map((m) => [m.campo, m.media]));
  const ca = porCampo.get('calcio_mg') || 0;
  const mg = porCampo.get('magnesio_mg') || 0;
  const caMg = mg > 0 && ca > 0 ? Math.round((ca / mg) * 100) / 100 : null;
  const densProt = analise.kcalMedia > 0 ? Math.round(((analise.protMedia || 0) / analise.kcalMedia) * 1000) / 10 : null;

  const norm = (val, min, max) => val == null ? 0 : Math.max(0, Math.min(100, Math.round(((val - min) / (max - min)) * 100)));
  return [
    {
      id: 'k_na', nome: 'Potássio : Sódio', valor: analise.razaoKNa, sufixo: ':1',
      otimoTxt: 'Ideal 2,0–10,0 : 1',
      status: analise.razaoKNa == null ? 'sem' : analise.razaoKNa >= 2 ? 'ok' : analise.razaoKNa >= 1.5 ? 'perto' : 'baixo',
      pct: norm(analise.razaoKNa, 0, 4), faixaIni: 50, faixaFim: 100,
    },
    {
      id: 'ca_mg', nome: 'Cálcio : Magnésio', valor: caMg, sufixo: ':1',
      otimoTxt: 'Ideal 1,7–2,8 : 1',
      status: caMg == null ? 'sem' : caMg >= 1.7 && caMg <= 2.8 ? 'ok' : 'perto',
      pct: norm(caMg, 0.5, 4.5), faixaIni: 30, faixaFim: 58,
    },
    {
      id: 'prot_100', nome: 'Proteína / 100 kcal', valor: densProt, sufixo: ' g',
      otimoTxt: 'Ideal ≥ 7,5 g',
      status: densProt == null ? 'sem' : densProt >= 7.5 ? 'ok' : densProt >= 6 ? 'perto' : 'baixo',
      pct: norm(densProt, 0, 14), faixaIni: 54, faixaFim: 100,
    },
    {
      id: 'fibra_1000', nome: 'Fibra / 1.000 kcal', valor: analise.fibraPor1000, sufixo: ' g',
      otimoTxt: 'Ideal ≥ 14 g',
      status: analise.fibraPor1000 >= 14 ? 'ok' : analise.fibraPor1000 >= 10 ? 'perto' : 'baixo',
      pct: norm(analise.fibraPor1000, 0, 24), faixaIni: 58, faixaFim: 100,
    },
  ];
}

/**
 * Oráculo de Nutrientes (estilo Cronometer Gold "Ask the Oracle"):
 * encontra alimentos naturais da TACO que cobrem MÚLTIPLOS déficits simultaneamente com menor custo calórico.
 */
export function oraculoNutrientes(lacunas = [], foods = [], { excluirIds = new Set(), n = 5 } = {}) {
  const alvos = (lacunas || []).filter((l) => l?.campo && l?.ref > 0).slice(0, 3);
  if (!alvos.length || !foods?.length) return [];
  const cruOk = (f) => !/\bcrua?s?\b/i.test(f.nome) || /fruta|verdura|hortali|oleaginos|nozes|sementes/i.test(f.grupo || '');
  const ehTemperoOuSeco = (nome) => /\b(desidratad|em p[oó]|salsa|coentro|cebolinha|manjeric[aã]o|or[eé]gano|pimenta|tempero|fermento|louro|alecrim|tomilho|hortel[aã]|sálvia|salvia|canela|cravo)\b/i.test(String(nome || ''));

  const avaliados = [];
  for (const f of foods) {
    if (f.fonte === 'TBCA' || !f.mic || !(f.kcal >= 10) || excluirIds.has(f.id) || !cruOk(f) || ehTemperoOuSeco(f.nome)) continue;
    const coberturas = [];
    let somaPct = 0, qtdCobertos = 0;
    for (const lac of alvos) {
      const val = Number(f.mic[lac.campo]) || 0;
      const pct100g = Math.min(150, Math.round((val / lac.ref) * 100));
      if (pct100g >= 10) {
        qtdCobertos += 1;
        somaPct += pct100g;
        coberturas.push({ campo: lac.campo, nome: lac.nome, pct100g });
      }
    }
    if (!qtdCobertos) continue;
    // Bônus forte para alimentos que cobrem 2 ou 3 lacunas ao mesmo tempo, dividido pelo custo calórico
    const score = (somaPct * (1 + (qtdCobertos - 1) * 0.65)) / Math.max(40, f.kcal);
    avaliados.push({
      id: f.id,
      nome: f.nome,
      kcal100: Math.round(f.kcal),
      qtdCobertos,
      coberturas,
      score: Math.round(score * 100) / 100,
    });
  }

  return avaliados
    .sort((a, b) => (b.qtdCobertos - a.qtdCobertos) || (b.score - a.score))
    .slice(0, n);
}
