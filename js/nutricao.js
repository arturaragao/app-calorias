// nutricao.js — qualidade do dia (heurística do app) e lacunas de micronutrientes → alimentos da TACO ricos neles.

import { MICROS, refMicro, somarMicros } from './micros.js';
import { normalizar } from './utils.js';

// ---------- Classificação NOVA e % das calorias de ultraprocessados ----------

const GRUPOS_IN_NATURA = new Set([
  'frutas e derivados',
  'verduras hortalicas e derivados',
  'leguminosas e derivados',
  'nozes e sementes',
  'ovos e derivados',
  'carnes e derivados',
  'pescados e frutos do mar',
  'cereais e derivados',
  'leite e derivados',
]);

const RX_PROCESSADO_NOME = /\b(embutid|presunto|salsicha|linguica|mortadela|salame|bacon|nugget|empanad|hamburguer|almondega|apresuntado|peito de peru|kani|salsichao|conserva|enlatad|em lata|em calda|compota|geleia|doce de|cristalizad|salgadinh|biscoit|bolacha|pao de forma|pao frances|pao de queijo|pao\b|bolo\b|torta|pizza|lasanha|macarrao|miojo|instantane|cereal matinal|barra de cereal|achocolatado|bebida lactea|petit suisse|requeijao|queijo processado|queijo\b|sobremesa|sorvete|pudim|refrigerante|suco em po|nectar|po para|tempero pronto|caldo em cubo|molho pronto|maionese|margarina|frita\b|frito\b|industrializad|saborizad|adocad|defumad|curad|torrad|farinha\b|tapioca|polvilho|granola)\b/;
const RX_BEBIDA_IN_NATURA = /^(agua|cafe infusao|cha\b)/;

/**
 * Classificação NOVA (1–4) de um item:
 * 1) Usa `nova` explícito do item/snapshot/alimento quando existir (1–4).
 * 2) Para itens da TACO/TBCA sem `nova` explícito: in natura / minimamente processados = NOVA 1.
 * 3) Sem dado confiável = null (não entra no denominador).
 */
export function novaDoItem(item, food = null) {
  const bruto = item?.nova?.grupo ?? item?.nova ?? item?.por100?.nova?.grupo ?? item?.por100?.nova ?? food?.nova?.grupo ?? food?.nova;
  const n = Number(bruto);
  if (Number.isFinite(n) && n >= 1 && n <= 4) return Math.round(n);

  const fonte = String(item?.fonte || food?.fonte || '').toUpperCase();
  const ehTabela = fonte === 'TACO' || fonte === 'TBCA' || /^(taco|tbca)-/i.test(String(item?.foodId || food?.id || ''));
  if (!ehTabela || item?.rapido) return null;

  const grupo = normalizar(item?.grupo || item?.por100?.grupo || food?.grupo || '');
  const nome = normalizar(item?.nome || food?.nome || '');
  if (!nome || RX_PROCESSADO_NOME.test(nome)) return null;
  if (GRUPOS_IN_NATURA.has(grupo)) return 1;
  if (grupo.startsWith('bebidas') && RX_BEBIDA_IN_NATURA.test(nome)) return 1;
  return null;
}

const RX_EMBUTIDO = /\b(embutid\w*|presunto|salsicha|linguica|mortadela|salame|bacon|nugget\w*|apresuntado|peito de peru|salsichao|nitrito\w*|nitrato\w*|ins\s*25[012]|e\s*25[012])\b/;
const RX_GORD_TRANS = /\b(gordura\s+(vegetal\s+)?(parcialmente\s+)?hidrogenad\w*|interesterificad\w*|margarina)\b/;
const RX_ACUCAR_ING = /\b(acucar\w*|sacarose|xarope de (milho|glicose|frutose|malte)|maltodextrina|dextrose|acucar invertido)\b/;
const RX_BEBIDA_ACUC = /\b(refrigerante|nectar|refresco em po|suco em po|achocolatado|energetico)\b/;
const RX_DOCE_SNACK = /\b(biscoito recheado|bolacha recheada|wafer|salgadinho|chips|miojo|macarrao instantaneo|bala\b|pirulito|chocolate ao leite|bombom|sorvete|pudim|sobremesa lactea)\b/;
const RX_EMULS_CRIT = /\b(carboximetilcelulose|ins\s*466|e\s*466|polissorbato\s*80|ins\s*433|e\s*433|carragena|ins\s*407|e\s*407)\b/;
const RX_MATRIZ_BOA = /\b(leite|soro do leite|soro de leite|whey|proteina do leite|proteina do soro|caseina|albumina|iogurte|kefir|soja|ervilha|arroz integral|aveia|trigo integral|centeio integral|chia|linhaca|cacau|polpa de|morango|banana|fruta)\b/;
const RX_SUPLEMENTO_PURO = /\b(whey|proteina isolada|proteina concentrada|proteina hidrolisada|albumina|caseina)\b/;

function listaDe(...fontes) {
  for (const src of fontes) {
    if (Array.isArray(src) && src.length) return src;
    if (typeof src === 'string' && src.trim()) return src.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

function numValido(...valores) {
  for (const v of valores) {
    if (v === undefined || v === null || v === '') continue;
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/**
 * Distinção científica entre ultraprocessados (NOVA 4) prejudiciais vs. de boa composição nutricional.
 * Baseada em coortes grandes (Chen et al. Lancet Reg Health 2023; Fang et al. BMJ 2024; Cordova et al. 2023; IARC; OMS):
 * o maior risco metabólico/cardiovascular concentra-se em bebidas açucaradas, carnes processadas, gordura trans,
 * snacks/biscoitos refinados com açúcar/sódio altos e baixa proteína/fibra; já laticínios/bebidas proteicas
 * sem açúcar adicionado elevado, whey e cereais 100% integrais tendem a perfil neutro ou favorável.
 * Devolve null se o item não for NOVA 4; caso contrário { nivel: 'bom'|'moderado'|'ruim', rotulo, resumo }.
 */
export function classificarUltraprocessado(item, food = null) {
  const novaG = novaDoItem(item, food);
  if (novaG !== 4) return null;

  const p100 = item?.por100 || null;
  const novaObj = (typeof item?.nova === 'object' && item.nova)
    || (typeof p100?.nova === 'object' && p100.nova)
    || (typeof food?.nova === 'object' && food.nova)
    || {};
  const nome = normalizar(item?.nome || food?.nome || '');
  const ingredientes = listaDe(item?.ingredientes, p100?.ingredientes, food?.ingredientes);
  const aditivos = listaDe(item?.aditivos, p100?.aditivos, food?.aditivos);
  const alertas = listaDe(item?.alertas, p100?.alertas, food?.alertas);

  const ingNorm = ingredientes.map((x) => normalizar(x)).filter(Boolean);
  const ingTexto = ingNorm.join(' , ');
  const aditTexto = aditivos.map((a) => normalizar(typeof a === 'string' ? a : `${a?.nome || ''} ${a?.codigo || ''}`)).join(' ');
  const tudoTexto = `${nome} ${ingTexto} ${aditTexto}`;

  const kcal = numValido(p100?.kcal, food?.kcal, item?.kcal, item?.n?.kcal) ?? 0;
  const prot = numValido(p100?.prot, food?.prot, item?.prot, item?.n?.prot) ?? 0;
  const fibra = numValido(p100?.fibra, food?.fibra, item?.fibra, item?.n?.fibra) ?? 0;
  const sodio = numValido(p100?.sodio_mg, food?.sodio_mg, item?.sodio_mg);
  const acucarAd = numValido(p100?.acucares_adicionados_g, food?.acucares_adicionados_g, item?.acucares_adicionados_g);
  const gordTrans = numValido(p100?.gord_trans_g, food?.gord_trans_g, item?.gord_trans_g);
  const gordSat = numValido(p100?.gord_sat_g, food?.gord_sat_g, item?.gord_sat_g);

  const protPor100kcal = kcal > 0 ? (prot / kcal) * 100 : 0;
  const fibraPor100kcal = kcal > 0 ? (fibra / kcal) * 100 : 0;
  const sodioPor100kcal = kcal > 0 && sodio != null ? (sodio / kcal) * 100 : 0;

  const motivosRuins = [];
  if (RX_EMBUTIDO.test(tudoTexto)) motivosRuins.push('carne processada/embutido ou nitritos (IARC grupo 1)');
  if ((gordTrans != null && gordTrans > 0.2) || RX_GORD_TRANS.test(tudoTexto)) motivosRuins.push('gordura trans ou hidrogenada');
  if (RX_BEBIDA_ACUC.test(nome)) motivosRuins.push('bebida açucarada');
  if (acucarAd != null && acucarAd >= 10) motivosRuins.push(`açúcar adicionado elevado (${Math.round(acucarAd)} g/100 g)`);
  if (ingNorm.slice(0, 2).some((i) => RX_ACUCAR_ING.test(i))) motivosRuins.push('açúcar ou xarope entre os primeiros ingredientes');
  if (sodio != null && sodio >= 600 && (sodioPor100kcal > 250 || protPor100kcal < 12)) motivosRuins.push(`sódio alto (${Math.round(sodio)} mg/100 g)`);
  if (RX_DOCE_SNACK.test(nome) && protPor100kcal < 6 && fibraPor100kcal < 2) motivosRuins.push('snack/doce refinado com baixa proteína e fibra');

  const temAlertaForte = alertas.some((a) => a?.nivel === 'alto' && a?.evidencia === 'forte' && !/sodio/i.test(a.titulo || ''));
  if (motivosRuins.length || temAlertaForte || novaObj.qualidade === 'ruim') {
    const det = motivosRuins.length ? motivosRuins.slice(0, 2).join('; ') : 'ingredientes ou perfil nutricional desfavorável';
    return {
      nivel: 'ruim',
      rotulo: 'Ultraprocessado ruim',
      resumo: `Evidência de prejuízo à saúde: ${det}. Vale limitar ou trocar por comida de verdade.`,
    };
  }

  const motivosAtencao = [];
  if (acucarAd != null && acucarAd > 4) motivosAtencao.push(`açúcar adicionado moderado (${Math.round(acucarAd * 10) / 10} g/100 g)`);
  if (ingNorm.slice(2, 5).some((i) => RX_ACUCAR_ING.test(i)) && !(acucarAd != null && acucarAd <= 3)) {
    motivosAtencao.push('contém açúcar/maltodextrina na lista de ingredientes');
  }
  if (gordSat != null && gordSat >= 6 && protPor100kcal < 10) motivosAtencao.push(`gordura saturada moderada/alta (${Math.round(gordSat * 10) / 10} g/100 g)`);
  if (RX_EMULS_CRIT.test(tudoTexto)) motivosAtencao.push('emulsificante/espessante sob estudo em microbiota (ex.: CMC, polissorbato 80 ou carragena)');

  const boaDensidade = protPor100kcal >= 7.5 || fibraPor100kcal >= 2.2;
  // Sem lista de ingredientes: só aceita 'bom' se a IA já auditou e marcou 'bom' ou for suplemento proteico puro de altíssima proteína
  const matrizComprovada = ingNorm.length
    ? ingNorm.slice(0, 3).some((i) => RX_MATRIZ_BOA.test(i))
    : (novaObj.qualidade === 'bom' || (RX_SUPLEMENTO_PURO.test(nome) && protPor100kcal >= 14));

  if (!motivosAtencao.length && novaObj.qualidade !== 'moderado' && boaDensidade && matrizComprovada) {
    const destaque = protPor100kcal >= 7.5
      ? `alta densidade proteica (${Math.round(protPor100kcal * 10) / 10} g/100 kcal)`
      : `boa densidade de fibras (${Math.round(fibraPor100kcal * 10) / 10} g/100 kcal)`;
    return {
      nivel: 'bom',
      rotulo: 'NOVA 4 · Boa composição',
      resumo: `Tecnicamente NOVA 4 pelo processamento industrial (ex.: proteína concentrada, aromatizante ou edulcorante), mas com ${destaque}, matriz real e sem ingredientes críticos (sem gordura trans, embutidos ou açúcar adicionado alto).`,
    };
  }

  const detMod = motivosAtencao.length
    ? motivosAtencao.slice(0, 2).join('; ')
    : (!boaDensidade
        ? 'baixa densidade de proteína e fibra para o valor calórico'
        : !ingNorm.length
          ? 'sem lista de ingredientes cadastrada para confirmar ausência de aditivos/açúcar'
          : 'composição mista — confira a lista de ingredientes');
  return {
    nivel: 'moderado',
    rotulo: 'NOVA 4 · Atenção',
    resumo: `Ultraprocessado intermediário: ${detMod}. Melhor consumir com moderação.`,
  };
}

/**
 * Percentual das calorias vindas de ultraprocessados (NOVA 4) entre os itens com NOVA conhecida.
 * Separa ultraprocessados ruins/atenção (`pctRuins`) dos de boa composição (`pctBons`).
 * Itens sem dado não entram na conta.
 */
export function pctUltraprocessados(itens = [], foodById = null) {
  let kcalTotal = 0, kcalClassificada = 0, kcalUltra = 0, nUltra = 0;
  let kcalRuins = 0, nRuins = 0, kcalBons = 0, nBons = 0;
  for (const it of itens || []) {
    if (!it || it.planejado) continue;
    const k = Number(it.n?.kcal) || 0;
    if (!(k > 0)) continue;
    kcalTotal += k;
    const f = it.foodId && foodById?.get ? foodById.get(it.foodId) : null;
    const nova = novaDoItem(it, f);
    if (nova >= 1 && nova <= 4) {
      kcalClassificada += k;
      if (nova === 4) {
        kcalUltra += k; nUltra += 1;
        const cl = classificarUltraprocessado(it, f);
        if (cl?.nivel === 'bom') { kcalBons += k; nBons += 1; }
        else { kcalRuins += k; nRuins += 1; }
      }
    }
  }
  const cobertura = kcalTotal > 0 ? Math.round((kcalClassificada / kcalTotal) * 100) / 100 : 0;
  const pct = kcalClassificada > 0 ? Math.round((kcalUltra / kcalClassificada) * 1000) / 10 : null;
  const pctRuins = kcalClassificada > 0 ? Math.round((kcalRuins / kcalClassificada) * 1000) / 10 : null;
  const pctBons = kcalClassificada > 0 ? Math.round((kcalBons / kcalClassificada) * 1000) / 10 : null;
  return { pct, kcalUltra, pctRuins, kcalRuins, nRuins, pctBons, kcalBons, nBons, kcalClassificada, kcalTotal, cobertura, nUltra };
}

/**
 * Pontuação 0–100 declarada como HEURÍSTICA do app (inspirada nas pontuações do Cronometer e na avaliação do Lifesum):
 * proteína × meta (30%), fibra × meta (25%), sódio dentro do limite (20%) e cobertura média dos micronutrientes com
 * referência DRI (25%, só se ≥ 50% das kcal tiverem dados de micronutrientes; senão os pesos são redistribuídos).
 * Faixas: < 40 baixa · 40–69 média · 70–84 boa · ≥ 85 ótima. Não é diagnóstico nem julgamento.
 * Também devolve `ultra` (% das calorias de ultraprocessados quando houver dados NOVA / TACO in natura).
 */
export function qualidadeDia(tot, meta, itens, { sexo = 'M', idade = 30, foodById = null } = {}) {
  if (!tot || !(tot.kcal > 0)) return null;
  const lim = (x) => Math.max(0, Math.min(1, x));
  const partes = [
    ['Proteína', 0.3, meta.prot > 0 ? lim(tot.prot / meta.prot) : null],
    ['Fibra', 0.25, meta.fibra > 0 ? lim(tot.fibra / meta.fibra) : null],
    ['Sódio', 0.2, meta.sodio > 0 ? (tot.sodio_mg <= meta.sodio ? 1 : lim(1 - (tot.sodio_mg - meta.sodio) / meta.sodio)) : null],
  ];
  const { tot: mic, cobertura } = somarMicros(itens);
  if (cobertura >= 0.5) {
    const fr = MICROS.filter((m) => refMicro(m, sexo, idade)).map((m) => lim(mic[m[0]] / refMicro(m, sexo, idade)));
    partes.push(['Micronutrientes', 0.25, fr.reduce((s, x) => s + x, 0) / fr.length]);
  }
  const validas = partes.filter((p) => p[2] != null);
  const peso = validas.reduce((s, p) => s + p[1], 0);
  if (!peso) return null;
  const nota = Math.round((validas.reduce((s, p) => s + p[1] * p[2], 0) / peso) * 100);
  const faixa = nota >= 85 ? 'ótima' : nota >= 70 ? 'boa' : nota >= 40 ? 'média' : 'baixa';
  const ultra = pctUltraprocessados(itens, foodById);
  return { nota, faixa, partes: validas.map(([nome, , v]) => ({ nome, pct: Math.round(v * 100) })), comMicros: cobertura >= 0.5, ultra };
}

/** Micronutriente mais abaixo da referência na média do período ({ campo, nome, un, media, ref, frac } ou null). */
export function maiorLacuna(itens, nDias, { sexo = 'M', idade = 30 } = {}) {
  const { tot, cobertura } = somarMicros(itens);
  if (!cobertura || !nDias) return null;
  return MICROS.filter((m) => refMicro(m, sexo, idade))
    .map((m) => ({ campo: m[0], nome: m[1], un: m[2], media: tot[m[0]] / nDias, ref: refMicro(m, sexo, idade) }))
    .map((x) => ({ ...x, frac: x.media / x.ref, cobertura }))
    .sort((a, b) => a.frac - b.frac)[0];
}

/**
 * Alimentos mais ricos no nutriente por 100 kcal (densidade), com valores da própria tabela.
 * Os que o usuário já come vêm em `seus`; o resto em `outros`. Ignora alimentos com < 5 kcal/100 g e sem o dado.
 */
export function alimentosRicos(campo, foods, preferidos = new Set(), n = 3) {
  // cru só para o que se come cru (frutas, verduras, castanhas); um por "tipo" (2 primeiras palavras) para variar
  const cruOk = (f) => !/\bcrua?s?\b/i.test(f.nome) || /fruta|verdura|hortali|oleaginos|nozes|sementes/i.test(f.grupo || '');
  const tipo = (f) => f.nome.toLowerCase().split(',').slice(0, 2).join(',');
  const dens = foods.filter((f) => f.mic?.[campo] > 0 && f.kcal >= 5 && cruOk(f))
    .map((f) => ({ f, por100kcal: (f.mic[campo] / f.kcal) * 100, por100g: f.mic[campo] }))
    .sort((a, b) => b.por100kcal - a.por100kcal);
  const variar = (l) => { const vistos = new Set(); return l.filter((x) => !vistos.has(tipo(x.f)) && vistos.add(tipo(x.f))).slice(0, n); };
  return { seus: variar(dens.filter((x) => preferidos.has(x.f.id))), outros: variar(dens.filter((x) => !preferidos.has(x.f.id))) };
}
