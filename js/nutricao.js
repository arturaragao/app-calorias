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

/**
 * Percentual das calorias vindas de ultraprocessados (NOVA 4) entre os itens com NOVA conhecida.
 * Itens sem dado não entram na conta. Devolve { pct, kcalUltra, kcalClassificada, kcalTotal, cobertura, nUltra }.
 */
export function pctUltraprocessados(itens = [], foodById = null) {
  let kcalTotal = 0, kcalClassificada = 0, kcalUltra = 0, nUltra = 0;
  for (const it of itens || []) {
    if (!it || it.planejado) continue;
    const k = Number(it.n?.kcal) || 0;
    if (!(k > 0)) continue;
    kcalTotal += k;
    const f = it.foodId && foodById?.get ? foodById.get(it.foodId) : null;
    const nova = novaDoItem(it, f);
    if (nova >= 1 && nova <= 4) {
      kcalClassificada += k;
      if (nova === 4) { kcalUltra += k; nUltra += 1; }
    }
  }
  const cobertura = kcalTotal > 0 ? Math.round((kcalClassificada / kcalTotal) * 100) / 100 : 0;
  const pct = kcalClassificada > 0 ? Math.round((kcalUltra / kcalClassificada) * 1000) / 10 : null;
  return { pct, kcalUltra, kcalClassificada, kcalTotal, cobertura, nUltra };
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
