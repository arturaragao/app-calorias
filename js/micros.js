import { normalizar } from './utils.js';
import { semParenteses, expandirSinonimos, raiz } from './foods.js';

// micros.js — micronutrientes da TACO (por 100 g em food.mic) e referências de ingestão diária.
// Referências: Dietary Reference Intakes (Institute of Medicine / National Academies), adultos 19–50 anos:
// RDA para Ca, Fe, Mg, P, Zn, vitaminas A, C, B1, B2, B6, niacina; potássio = AI (NASEM, DRI for Sodium and Potassium, 2019).
// Colesterol não tem meta (só exibido).

export const MICROS = [
  // [campo, nome, unidade, ref homem, ref mulher]
  ['calcio_mg', 'Cálcio', 'mg', 1000, 1000],
  ['ferro_mg', 'Ferro', 'mg', 8, 18],
  ['magnesio_mg', 'Magnésio', 'mg', 400, 310],
  ['fosforo_mg', 'Fósforo', 'mg', 700, 700],
  ['potassio_mg', 'Potássio', 'mg', 3400, 2600],
  ['zinco_mg', 'Zinco', 'mg', 11, 8],
  ['vita_ug', 'Vitamina A (RAE)', 'µg', 900, 700],
  ['vitc_mg', 'Vitamina C', 'mg', 90, 75],
  ['tiamina_mg', 'Tiamina (B1)', 'mg', 1.2, 1.1],
  ['riboflavina_mg', 'Riboflavina (B2)', 'mg', 1.3, 1.1],
  ['piridoxina_mg', 'Piridoxina (B6)', 'mg', 1.3, 1.3],
  ['niacina_mg', 'Niacina (B3)', 'mg', 16, 14],
  ['colest_mg', 'Colesterol', 'mg', null, null],
];

export const refMicro = (m, sexo, idade = 30) => {
  if (m[0] === 'magnesio_mg' && idade > 30) return sexo === 'F' ? 320 : 420;
  return sexo === 'F' ? m[4] : m[3];
};

/**
 * Soma os micronutrientes de uma lista de itens do diário.
 * Ordem de prioridade ESTRITA por campo (nunca sobrescreve dado real com fonte inferior):
 *   1º `micDe(item)`      — impresso no rótulo ou tabela nativa (TACO/TBCA direta)
 *   2º `micEqDe(item)`    — equivalente de referência TBCA/TACO (escalado pelos macros)
 *   3º `micEstDe(item)`   — estimativa por IA (`por100.micEstimado`)
 *
 * Mantém compatibilidade total com chamadas antigas (os 3 últimos parâmetros são opcionais).
 */
export function somarMicros(
  itens,
  micDe = (it) => it.por100?.mic,
  micEstDe = (it) => it.por100?.micEstimado,
  micEqDe = (it) => it.por100?.micEq || it.micEq || null,
  micEqRefDe = (it) => it.por100?.equivalenteRef || it.equivalenteRef || null,
) {
  const tot = Object.fromEntries(MICROS.map(([k]) => [k, 0]));
  const equivalentes = Object.fromEntries(MICROS.map(([k]) => [k, 0]));
  const estimados = Object.fromEntries(MICROS.map(([k]) => [k, 0]));
  const fontesEqSet = new Map();
  let kcalTotal = 0, kcalCom = 0, kcalImpresso = 0, kcalEquivalente = 0, kcalEstimado = 0;
  let temEquivalente = false, temEstimativa = false;

  for (const it of itens) {
    if (it.planejado) continue;
    const k = it.n?.kcal || 0;
    kcalTotal += k;
    const mic = micDe(it);
    const eq = micEqDe(it);
    const est = micEstDe(it);
    if ((!mic && !eq && !est) || !it.g) continue;
    let usouImpresso = false, usouEq = false, usouEst = false;
    for (const [c] of MICROS) {
      if (mic && mic[c] != null) {
        tot[c] += (mic[c] * it.g) / 100;
        usouImpresso = true;
      } else if (eq && eq[c] != null) {
        const v = (eq[c] * it.g) / 100;
        tot[c] += v;
        equivalentes[c] += v;
        usouEq = true;
      } else if (est && est[c] != null) {
        const v = (est[c] * it.g) / 100;
        tot[c] += v;
        estimados[c] += v;
        usouEst = true;
      }
    }
    if (usouImpresso || usouEq || usouEst) kcalCom += k;
    if (usouImpresso) kcalImpresso += k;
    if (usouEq) {
      kcalEquivalente += k;
      temEquivalente = true;
      const ref = micEqRefDe(it);
      if (ref?.id && !fontesEqSet.has(ref.id)) fontesEqSet.set(ref.id, { id: ref.id, nome: ref.nome, fonte: ref.fonte || 'TBCA' });
    }
    if (usouEst) { kcalEstimado += k; temEstimativa = true; }
  }
  return {
    tot,
    equivalentes,
    estimados,
    temEquivalente,
    temEstimativa,
    fontesEq: [...fontesEqSet.values()],
    cobertura: kcalTotal ? kcalCom / kcalTotal : 0,
    coberturaImpressa: kcalTotal ? kcalImpresso / kcalTotal : 0,
    kcalEquivalente,
    kcalEstimado,
  };
}

/**
 * Os `n` micronutrientes com meta mais distantes dela no dia (menor fração da referência).
 * Só faz sentido com cobertura razoável; devolve [] se nenhum item tem micronutrientes.
 */
export function microsMaisDistantes(itens, sexo, idade, n = 3, micDe, micEstDe, micEqDe, micEqRefDe) {
  const { tot, equivalentes, estimados, temEquivalente, temEstimativa, cobertura } = somarMicros(
    itens, micDe, micEstDe, micEqDe, micEqRefDe,
  );
  if (!cobertura) return [];
  return MICROS.filter((m) => refMicro(m, sexo, idade))
    .map((m) => {
      const temEst = estimados[m[0]] > 0;
      const temEq = equivalentes[m[0]] > 0;
      return {
        campo: m[0], nome: m[1], un: m[2],
        val: tot[m[0]], ref: refMicro(m, sexo, idade),
        frac: tot[m[0]] / refMicro(m, sexo, idade),
        equivalente: temEq,
        estimado: temEst,
        origem: temEst ? 'estimado' : temEq ? 'equivalente' : 'impresso',
      };
    })
    .sort((a, b) => a.frac - b.frac).slice(0, n)
    .map((x) => ({ ...x, cobertura, temEquivalente, temEstimativa }));
}

// ---------- Equivalentes de referência TBCA/TACO ----------
// Regras:
// - Dado real primeiro: busca local em foods.json (TACO/TBCA) por nome, categoria e ingredientes.
// - Escala por macros: lipossolúveis (vit A, colesterol) escalam por gordura; proteicos/estruturais por proteína
//   (quando o equivalente tem proteína relevante >= 1 g/100 g); demais por energia (kcal).
//   Fatores dentro de ±5% ficam em 1 (sem ruído). Cálculos em precisão total; arredondar só na exibição.
// - Prioridade: impresso no rótulo/tabela nativa > equivalente TBCA/TACO > estimativa por IA.
// - Persistência: store `kv` (chave `equivalentesMicros`), sem alterar o esquema do IndexedDB.


export const CHAVE_KV_EQUIVALENTES = 'equivalentesMicros';

const MICROS_LIPOSOLUVEIS = new Set(['vita_ug', 'colest_mg']);
const MICROS_PROTEICOS = new Set([
  'calcio_mg', 'fosforo_mg', 'zinco_mg', 'ferro_mg',
  'riboflavina_mg', 'niacina_mg', 'piridoxina_mg',
]);

// Palavras que não ajudam a identificar o alimento base na TACO/TBCA
const STOPWORDS = new Set([
  'de', 'da', 'do', 'das', 'dos', 'em', 'na', 'no', 'nas', 'nos', 'com', 'sem', 'c', 's',
  'e', 'ou', 'a', 'o', 'as', 'os', 'um', 'uma', 'para', 'por', 'tipo', 'marca', 'pacote',
  'embalagem', 'unidade', 'un', 'unidades', 'lata', 'garrafa', 'pote', 'cx', 'caixa',
  'sach', 'sache', 'gr', 'g', 'kg', 'ml', 'l', 'fit', 'premium', 'original', 'novo', 'nova',
  'sabor', 'linha', 'classic', 'plus', 'extra', 'super', 'ultra', 'artesanal',
]);

// Qualificadores que indicam preparação composta (penalizados se o produto não mencionar)
const COMPOSTOS_RX = /\b(sanduiche|misto quente|queijo quente|hamburguer|pizza|torta|pastel|lasanha|nhoque|molho|salada|farofa|risoto|pure|sopa|creme de|rechead[oa]|empanad[oa])\b/;

// Termos importantes de tipo/perfil que merecem bônus se baterem e penalidade se faltarem
const QUALIFICADORES_CHAVE = [
  'integral', 'desnatado', 'semidesnatado', 'light', 'zero', 'diet', 'assado', 'frito',
  'grelhado', 'cozido', 'cru', 'forma', 'frances', 'grego', 'natural', 'branco', 'preto',
  'aveia', 'centeio', 'milho', 'arroz', 'trigo', 'soja', 'amendoim', 'cacau', 'morango',
  'chocolate', 'baunilha', 'queijo', 'frango', 'bovina', 'suina', 'peixe', 'atum', 'salmao',
];

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export const temMicros = (f) => !!(f?.mic && Object.values(f.mic).some((v) => v != null));

/** Remove a marca e tokens de ruído ("Marca X", "300g", preposições) para focar no alimento base. */
export function limparNomeParaBusca(nome = '', marca = '', sinonimos = null) {
  let base = normalizar(String(nome || ''));
  if (!base) return '';
  // Remove "Marca X" / "marca foo" típico de produtos genéricos ou com rótulo
  base = base.replace(/\bmarca\s+[a-z0-9]{1,20}\b/g, ' ').replace(/\b\d+(?:[.,]\d+)?\s*(?:g|kg|mg|ml|l)\b/g, ' ');
  if (marca) {
    const mNorm = normalizar(marca);
    if (mNorm && mNorm.length >= 2) base = ` ${base} `.split(` ${mNorm} `).join(' ');
  }
  const limpo = base.replace(/\s+/g, ' ').trim();
  return sinonimos ? expandirSinonimos(limpo, sinonimos) : limpo;
}

/** Radical aproximado (ignora plural e gênero o/a em adjetivos >= 4 letras: cozido/cozida, cru/crua). */
function radical(p) {
  const r = raiz(p);
  if (r.length >= 4 && /[oa]$/.test(r)) return r.slice(0, -1);
  if (r.length >= 3 && (r === 'cru' || r === 'crua')) return 'cru';
  return r;
}

/** Verifica se termo do produto casa com palavra do candidato (exato, raiz ou gênero). */
function termoCasa(t, p) {
  if (p === t) return true;
  const rt = raiz(t), rp = raiz(p);
  if (p === rt || rp === rt) return true;
  if (t.length >= 3 && radical(t) === radical(p)) return true;
  return p.length >= 3 && t.length >= 3 && (p.startsWith(t) || p.startsWith(rt));
}

// Modos de preparo isolados não devem empatar com o alimento principal
const PREPAROS_GENERICOS = new Set(['cozido', 'cozida', 'cru', 'crua', 'assado', 'assada', 'frito', 'frita', 'grelhado', 'grelhada', 'refogado', 'refogada', 'ralado', 'ralada', 'fatiado', 'fatiada', 'po', 'em']);
/** Extrai palavras úteis (sem stopwords) em forma normalizada. */
function tokensUteis(txt) {
  return normalizar(txt)
    .split(' ')
    .filter((t) => t && t.length >= 2 && !STOPWORDS.has(t));
}

/** Extrai lista de tokens dos primeiros ingredientes (ordem decrescente de quantidade no rótulo). */
function tokensIngredientes(ingredientes) {
  const arr = Array.isArray(ingredientes)
    ? ingredientes
    : typeof ingredientes === 'string'
      ? ingredientes.split(/[,;\n]+/)
      : [];
  const out = [];
  for (const ing of arr.slice(0, 4)) {
    for (const t of tokensUteis(ing)) {
      if (!out.includes(t)) out.push(t);
    }
  }
  return out.slice(0, 8);
}

/** Distância relativa suave entre macros/kcal do produto e do candidato (0 = idêntico, 1 = bem distante). */
function distanciaMacros(produto, eq) {
  const diffs = [];
  const add = (a, b, esc) => {
    if (a == null || b == null || !Number.isFinite(Number(a)) || !Number.isFinite(Number(b))) return;
    const denom = Math.max(esc, Number(a), Number(b));
    diffs.push(Math.abs(Number(a) - Number(b)) / denom);
  };
  add(produto?.kcal, eq?.kcal, 80);
  add(produto?.prot, eq?.prot, 5);
  add(produto?.carb, eq?.carb, 10);
  add(produto?.gord, eq?.gord, 5);
  if (!diffs.length) return 0.5;
  return diffs.reduce((s, d) => s + d, 0) / diffs.length;
}

/**
 * Propõe os melhores equivalentes da base local (TACO/TBCA) que possuam micronutrientes.
 * Considera nome normalizado sem acento, sinônimos de porcoes.json, categoria/grupo e ingredientes.
 * Devolve [{ food, score, motivo }].
 */
export function sugerirEquivalentes(produto, base, { limite = 3 } = {}) {
  if (!produto || !base) return [];
  const foods = Array.isArray(base) ? base : base.foods || [];
  const sinonimos = base.porcoes?.sinonimos || null;
  const indice = Array.isArray(base.indice) ? base.indice : null;

  const qRaw = limparNomeParaBusca(produto.nome, produto.marca, null);
  const qExp = sinonimos ? expandirSinonimos(qRaw, sinonimos) : qRaw;
  const qTokens = tokensUteis(qRaw);
  const qExpTokens = tokensUteis(qExp);
  const qRaizes = new Set(qExpTokens.map(raiz));
  const ingTokens = tokensIngredientes(produto.ingredientes);
  const grupoProd = normalizar(produto.categoria || produto.grupo || '');
  const prodEhComposto = COMPOSTOS_RX.test(qRaw);

  if (!qExpTokens.length && !ingTokens.length) return [];

  // Usa tokens do nome original e expandido sem repetir
  const todosTermos = [...new Set([...qExpTokens, ...qTokens])];
  const primeiroTermo = qExpTokens[0] || qTokens[0] || '';
  const primeiroRaw = qTokens[0] || '';
  const qualifProd = QUALIFICADORES_CHAVE.filter((q) => qExpTokens.includes(q) || qTokens.includes(q));

  const resultados = [];
  const fonteIter = indice || foods.map((f) => {
    const norm = normalizar(f.fonte === 'TBCA' ? semParenteses(f.nome) : f.nome);
    return { f, norm, palavras: norm.split(' ') };
  });

  for (const e of fonteIter) {
    const f = e.f;
    // Apenas base real (TACO/TBCA) com micronutrientes
    if (f.fonte !== 'TACO' && f.fonte !== 'TBCA') continue;
    if (!temMicros(f)) continue;

    const palSet = new Set(e.palavras);
    const raizesCand = new Set(e.palavras.map(radical));

    // Conta cobertura de termos do nome (original + expandido por sinônimos)
    let acertosExp = 0;
    let acertosRaw = 0;
    let acertouPrincipal = false;
    for (const t of qExpTokens) {
      if (e.palavras.some((p) => termoCasa(t, p))) {
        acertosExp++;
        if (!PREPAROS_GENERICOS.has(t)) acertouPrincipal = true;
      }
    }
    for (const t of qTokens) {
      if (e.palavras.some((p) => termoCasa(t, p))) {
        acertosRaw++;
        if (!PREPAROS_GENERICOS.has(t)) acertouPrincipal = true;
      }
    }
    const maxAcertos = Math.max(acertosExp, acertosRaw);

    // Ingredientes ajudam especialmente quando o nome comercial é vago (ex.: fantasia)
    let acertosIng = 0;
    if (ingTokens.length) {
      for (const t of ingTokens) {
        if (palSet.has(t) || raizesCand.has(radical(t))) acertosIng++;
      }
    }

    if ((maxAcertos === 0 || (!acertouPrincipal && acertosIng === 0)) && acertosIng < 2) continue;

    const cobExp = qExpTokens.length ? acertosExp / qExpTokens.length : 0;
    const cobRaw = qTokens.length ? acertosRaw / qTokens.length : 0;
    const coberturaNome = Math.max(cobExp, cobRaw);

    let score = coberturaNome * 60 + maxAcertos * 8;

    // Bônus se começa com o mesmo alimento principal ("Pão, ..." vs "Sanduíche, pão ...")
    const p0 = e.palavras[0] || '';
    if (p0 && (p0 === primeiroTermo || p0 === primeiroRaw || p0 === raiz(primeiroTermo) || p0 === raiz(primeiroRaw))) {
      score += 24;
    } else if (e.palavras.slice(0, 2).some((p) => p === primeiroTermo || p === primeiroRaw || qRaizes.has(raiz(p)))) {
      score += 8;
    }

    // Penaliza preparações compostas (sanduíche, molho, salada...) quando o produto não é composto
    if (!prodEhComposto && COMPOSTOS_RX.test(e.norm)) {
      score -= 35;
    }

    // Penaliza ingredientes listados entre parênteses na TBCA? `e.norm` já vem sem parênteses,
    // mas também favorecemos nomes mais concisos (alimento base em vez de variação muito longa).
    score -= Math.max(0, e.palavras.length - 4) * 1.4;

    // Qualificadores importantes (integral, desnatado, light, zero, grego, etc.)
    for (const qf of qualifProd) {
      if (palSet.has(qf) || raizesCand.has(raiz(qf))) score += 10;
      else score -= 6;
    }

    // Categoria / grupo
    const grupoCand = normalizar(f.grupo || '');
    if (grupoProd && grupoCand && (grupoCand.includes(grupoProd) || grupoProd.includes(grupoCand.split(' ')[0]))) {
      score += 10;
    }

    // Reforço por ingredientes (peso menor que o nome)
    if (acertosIng > 0) score += Math.min(12, acertosIng * 3.5);

    // Proximidade energética/macros como desempate forte entre bons candidatos
    const dMac = distanciaMacros(produto, f);
    score += (1 - dMac) * 14;

    // Pequeno desempate para TBCA se tiver mais campos preenchidos (ex.: vit A e vit C)
    const nMic = Object.values(f.mic).filter((v) => v != null).length;
    score += Math.min(3, nMic * 0.2);

    const motivos = [];
    if (maxAcertos >= Math.min(2, todosTermos.length)) motivos.push('nome');
    if (acertosIng > 0) motivos.push('ingredientes');
    if (grupoProd && grupoCand && grupoCand.includes(grupoProd.split(' ')[0])) motivos.push('categoria');
    if (dMac < 0.25 && (produto.kcal != null || produto.prot != null)) motivos.push('macros próximos');

    resultados.push({
      food: f,
      score: Math.round(score * 100) / 100,
      motivo: motivos.join(' · ') || 'semelhança de nome',
    });
  }

  resultados.sort((a, b) => b.score - a.score || a.food.nome.length - b.food.nome.length || a.food.nome.localeCompare(b.food.nome, 'pt-BR'));
  return resultados.slice(0, limite);
}

/**
 * Escala os micronutrientes do equivalente TBCA/TACO pelos macros/energia impressos no produto.
 * - Lipossolúveis (vita_ug, colest_mg): razão gordura produto / gordura eq (clamp [0; 2,5]).
 * - Estruturais/proteicos (Ca, P, Zn, Fe, B2, B3, B6): razão proteína se eq.prot >= 1 g/100 g
 *   (preserva cálcio em laticínio desnatado), senão energia.
 * - Demais (K, Mg, B1, vit C): razão energia (kcal) produto / eq (clamp [0,1; 2,5]).
 * Diferenças menores que 5% ficam com fator 1 (sem ruído).
 * Retorna { mic, fatores, resumoEscala }.
 */
export function escalarMicrosPorMacros(eqFood, produto = {}) {
  const micOrig = eqFood?.mic;
  if (!micOrig || typeof micOrig !== 'object') return { mic: {}, fatores: {}, resumoEscala: [] };

  const numPos = (v) => (v != null && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null);
  const prodKcal = numPos(produto?.kcal);
  const prodProt = numPos(produto?.prot);
  const prodGord = numPos(produto?.gord);
  const eqKcal = numPos(eqFood?.kcal);
  const eqProt = numPos(eqFood?.prot);
  const eqGord = numPos(eqFood?.gord);

  const normFator = (r, min, max) => {
    const c = clamp(r, min, max);
    return Math.abs(c - 1) < 0.05 ? 1 : c;
  };

  const fatorGord = prodGord != null && eqGord != null && eqGord > 0 ? normFator(prodGord / eqGord, 0, 2.5) : 1;
  const fatorProt = prodProt != null && eqProt != null && eqProt >= 1 ? normFator(prodProt / eqProt, 0.1, 2.5) : null;
  const fatorKcal = prodKcal != null && eqKcal != null && eqKcal > 0 ? normFator(prodKcal / eqKcal, 0.1, 2.5) : 1;

  const mic = {};
  const fatores = {};
  const usouGord = [];
  const usouProt = [];
  const usouKcal = [];

  for (const [campo] of MICROS) {
    const val = micOrig[campo];
    if (val == null || !Number.isFinite(Number(val))) continue;
    let f = 1;
    let base = 'nenhuma';
    if (MICROS_LIPOSOLUVEIS.has(campo)) {
      if (prodGord != null && eqGord != null && eqGord > 0) {
        f = fatorGord;
        base = 'gordura';
      } else {
        f = fatorKcal;
        base = 'kcal';
      }
    } else if (MICROS_PROTEICOS.has(campo)) {
      if (fatorProt != null) {
        f = fatorProt;
        base = 'proteína';
      } else {
        f = fatorKcal;
        base = 'kcal';
      }
    } else {
      f = fatorKcal;
      base = 'kcal';
    }
    mic[campo] = Number(val) * f;
    fatores[campo] = f;
    if (f !== 1) {
      if (base === 'gordura') usouGord.push(campo);
      else if (base === 'proteína') usouProt.push(campo);
      else usouKcal.push(campo);
    }
  }

  const resumoEscala = [];
  const fmtF = (x) => String(Math.round(x * 100) / 100).replace('.', ',');
  if (usouGord.length) resumoEscala.push(`lipossolúveis pela gordura (×${fmtF(fatorGord)})`);
  if (usouProt.length) resumoEscala.push(`proteicos/minerais pela proteína (×${fmtF(fatorProt)})`);
  if (usouKcal.length) resumoEscala.push(`energia (×${fmtF(fatorKcal)})`);

  return { mic, fatores, resumoEscala };
}

/** Cria o registro compacto de vínculo ao equivalente TBCA/TACO (pronto para salvar em alimento e no kv). */
export function montarRegistroEquivalente(eqFood, produto = {}, { escolhidoPor = 'auto' } = {}) {
  if (!eqFood?.id || !temMicros(eqFood)) return null;
  const esc = escalarMicrosPorMacros(eqFood, produto);
  return {
    id: eqFood.id,
    nome: eqFood.nome,
    fonte: eqFood.fonte || 'TBCA',
    escolhidoPor, // 'auto' | 'manual' | 'ia'
    micEq: esc.mic,
    fatores: esc.fatores,
    resumoEscala: esc.resumoEscala,
    atualizadoEm: Date.now(),
  };
}

/** Rótulo literal exigido para marcar origem do equivalente: "da TBCA: <nome>" ou "da TACO: <nome>". */
export function rotuloOrigemEq(eq) {
  if (!eq?.nome) return '';
  const fonte = eq.fonte === 'TACO' ? 'TACO' : 'TBCA';
  return `da ${fonte}: ${eq.nome}`;
}

/** Chave estável para buscar equivalente de um alimento ou item no store kv. */
export function chaveEquivalenteItem(obj) {
  if (!obj) return '';
  if (obj.foodId) return String(obj.foodId);
  if (obj.id && !obj.rapido) return String(obj.id);
  if (obj.rapido && obj.nome) return `rapido:${normalizar(obj.nome)}`;
  return obj.id ? String(obj.id) : '';
}

/**
 * Busca o registro de equivalente aplicável a um alimento ou item do diário.
 * Ordem: snapshot/campo do próprio objeto → mapa `kv/equivalentesMicros` (por id/foodId ou `rapido:<nome>`).
 * Respeita opt-out explícito (`{ ignorado: true }`) no mapa para não reativar equivalente removido manualmente.
 */
export function obterRegistroEquivalente(obj, eqMapa = null, base = null) {
  if (!obj) return null;
  const k1 = obj.foodId ? String(obj.foodId) : '';
  const k2 = obj.id ? String(obj.id) : '';
  const k3 = obj.rapido && obj.nome ? `rapido:${normalizar(obj.nome)}` : '';
  const regMapa = eqMapa && typeof eqMapa === 'object'
    ? ((k1 && eqMapa[k1]) || (k2 && eqMapa[k2]) || (k3 && eqMapa[k3]) || null)
    : null;
  if (regMapa?.ignorado) return null;
  // 1) Snapshot do item do diário
  if (obj.por100?.micEq && obj.por100?.equivalenteRef) {
    return { ...obj.por100.equivalenteRef, micEq: obj.por100.micEq };
  }
  // 2) Campo no próprio alimento (Meus alimentos)
  if (obj.equivalenteRef?.id) {
    if (obj.micEq && Object.keys(obj.micEq).length) {
      return { ...obj.equivalenteRef, micEq: obj.micEq };
    }
    const eqFood = base?.porId?.get(obj.equivalenteRef.id);
    if (eqFood) {
      const esc = escalarMicrosPorMacros(eqFood, obj);
      return { ...obj.equivalenteRef, nome: eqFood.nome, fonte: eqFood.fonte || obj.equivalenteRef.fonte || 'TBCA', micEq: esc.mic, resumoEscala: esc.resumoEscala };
    }
  }
  // 3) Mapa no store kv
  if (regMapa && regMapa.id) {
    if (regMapa.micEq && Object.keys(regMapa.micEq).length) return regMapa;
    const eqFood = base?.porId?.get(regMapa.id) || null;
    if (eqFood) {
      const prod = obj.por100 || obj;
      const esc = escalarMicrosPorMacros(eqFood, prod);
      return { ...regMapa, nome: eqFood.nome, fonte: eqFood.fonte || regMapa.fonte || 'TBCA', micEq: esc.mic, resumoEscala: esc.resumoEscala };
    }
  }
  return null;
}

/**
 * Resolve cada micronutriente de um alimento/item seguindo a prioridade estrita:
 * 1) impresso no rótulo / tabela nativa (`mic`)
 * 2) equivalente TBCA/TACO (`micEq` / `equivalenteRef` / `eqMapa`)
 * 3) estimativa por IA (`microsEstimados` / `por100.micEstimado`)
 */
export function resolverMicrosComOrigem(obj, { eqMapa = null, base = null } = {}) {
  const idBase = obj?.foodId || obj?.id;
  const micImpresso = obj?.por100?.mic || obj?.mic || (idBase && base?.porId?.get(idBase)?.mic) || null;
  const eqReg = obterRegistroEquivalente(obj, eqMapa, base);
  const micEq = eqReg?.micEq || null;
  const micEst = obj?.por100?.micEstimado || obj?.microsEstimados || (idBase && base?.porId?.get(idBase)?.microsEstimados) || null;

  const valores = {};
  const origens = {};
  let temImpresso = false;
  let temEquivalente = false;
  let temEstimado = false;

  for (const [campo] of MICROS) {
    if (micImpresso && micImpresso[campo] != null) {
      valores[campo] = micImpresso[campo];
      origens[campo] = 'impresso';
      temImpresso = true;
    } else if (micEq && micEq[campo] != null) {
      valores[campo] = micEq[campo];
      origens[campo] = 'equivalente';
      temEquivalente = true;
    } else if (micEst && micEst[campo] != null) {
      valores[campo] = micEst[campo];
      origens[campo] = 'estimado';
      temEstimado = true;
    }
  }

  return {
    valores,
    origens,
    eqRef: eqReg ? {
      id: eqReg.id,
      nome: eqReg.nome,
      fonte: eqReg.fonte || 'TBCA',
      escolhidoPor: eqReg.escolhidoPor || 'auto',
      resumoEscala: eqReg.resumoEscala || [],
    } : null,
    temImpresso,
    temEquivalente,
    temEstimado,
  };
}

/** Verifica se um alimento de "Meus alimentos" precisa de equivalente (sem micros impressos nem equivalente). */
export function precisaEquivalente(food, eqMapa = null) {
  if (!food) return false;
  if (temMicros(food)) return false;
  if (food.equivalenteRef?.id) return false;
  const chave = chaveEquivalenteItem(food);
  if (chave && eqMapa && (eqMapa[chave]?.id || eqMapa[chave]?.ignorado)) return false;
  if (eqMapa && (eqMapa[food.id]?.id || eqMapa[food.id]?.ignorado)) return false;
  return true;
}

export const SCORE_MIN_AUTO = 62;

const SUPLEMENTO_AUTO_RX = /\b(whey|creatina|bcaa|glutamina|pre\s*treino|hipercalorico|albumina|caseina|colageno|termogenico|cafeina|barra\s+de\s+proteina|protein\s+bar|isotonic[oa]|maltodextrina|dextrose|palatinose)\b/;
const REFEICAO_GENERICA_RX = /\b(marmita|prato\s+feito|self\s*service|rodizio|buffet|refeicao|lanche\s+da\s+tarde|cafe\s+da\s+manha|almoco|jantar|ceia|dia\s+do\s+lixo|livre)\b/;

/**
 * Escolhe automaticamente o melhor equivalente TBCA/TACO para um alimento/produto sem tabela de micros,
 * desde que a pontuação de correspondência atinja `scoreMin`, não seja suplemento/refeição genérica
 * e os macros sejam compatíveis com o alimento de referência.
 */
export function escolherEquivalenteAuto(produto, base, { scoreMin = SCORE_MIN_AUTO } = {}) {
  if (!produto || !base?.foods?.length) return null;
  if (temMicros(produto)) return null;
  const nome = String(produto.nome || '').trim();
  if (nome.length < 3) return null;
  const norm = normalizar(nome);
  if (SUPLEMENTO_AUTO_RX.test(norm) || REFEICAO_GENERICA_RX.test(norm)) return null;
  const hits = sugerirEquivalentes(produto, base, { limite: 1 });
  if (!hits.length || hits[0].score < scoreMin) return null;
  const cand = hits[0].food;
  const temMacrosProd = (produto.kcal != null && Number(produto.kcal) > 0) || (produto.prot != null && Number(produto.prot) > 0);
  if (temMacrosProd && distanciaMacros(produto, cand) > 0.45) return null;
  return montarRegistroEquivalente(cand, produto, { escolhidoPor: 'auto' });
}

/** Mescla dois mapas de equivalentes (por chave), privilegiando escolhas manuais/opt-outs e timestamps mais recentes. */
export function mesclarMapasEquivalentes(local = {}, remoto = {}) {
  const a = local && typeof local === 'object' ? local : {};
  const b = remoto && typeof remoto === 'object' ? remoto : {};
  const ehHumano = (r) => !!(r && (r.ignorado || r.escolhidoPor === 'manual' || r.escolhidoPor === 'ia'));
  const out = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const la = a[k];
    const rb = b[k];
    if (!la) { out[k] = rb; continue; }
    if (!rb) { out[k] = la; continue; }
    const ha = ehHumano(la);
    const hb = ehHumano(rb);
    if (ha !== hb) { out[k] = ha ? la : rb; continue; }
    const ta = Number(la.atualizadoEm) || 0;
    const tb = Number(rb.atualizadoEm) || 0;
    out[k] = tb > ta ? rb : la;
  }
  return out;
}

/** Aplica o registro de equivalente ao objeto de alimento (mantendo `mic` impresso intacto). */
export function aplicarEquivalenteNoAlimento(food, eqReg) {
  if (!food) return food;
  const copia = { ...food };
  if (!eqReg) {
    delete copia.equivalenteRef;
    delete copia.micEq;
    return copia;
  }
  copia.equivalenteRef = {
    id: eqReg.id,
    nome: eqReg.nome,
    fonte: eqReg.fonte || 'TBCA',
    escolhidoPor: eqReg.escolhidoPor || 'auto',
    resumoEscala: eqReg.resumoEscala || [],
    atualizadoEm: eqReg.atualizadoEm || Date.now(),
  };
  copia.micEq = eqReg.micEq;
  return copia;
}

// ---------- Persistência no store kv (sem alterar o esquema do IndexedDB) ----------

let cacheMapa = null;
let filaEqKv = Promise.resolve();

export function limparEquivalentesCache() { cacheMapa = null; }

const ehEscolhaHumanaEq = (r) => !!(r && (r.ignorado || r.escolhidoPor === 'manual' || r.escolhidoPor === 'ia'));

async function lerMapaCru(store) {
  try {
    const raw = await store.get('kv', CHAVE_KV_EQUIVALENTES);
    return raw && typeof raw === 'object' ? { ...raw } : {};
  } catch {
    return {};
  }
}

export async function lerEquivalentesKv(store) {
  if (cacheMapa) return cacheMapa;
  cacheMapa = await lerMapaCru(store);
  return cacheMapa;
}

function enfileirarEscritaEq(fn) {
  const proxima = filaEqKv.then(fn, fn);
  filaEqKv = proxima.catch(() => {});
  return proxima;
}

export async function salvarEquivalenteKv(store, chave, registro) {
  if (!chave) return null;
  return enfileirarEscritaEq(async () => {
    const atual = await lerMapaCru(store);
    const proximo = { ...atual };
    const existente = proximo[chave];
    if (registro && !ehEscolhaHumanaEq(registro) && ehEscolhaHumanaEq(existente)) {
      cacheMapa = proximo;
      return existente;
    }
    if (!registro) delete proximo[chave];
    else proximo[chave] = registro;
    await store.put('kv', CHAVE_KV_EQUIVALENTES, proximo);
    cacheMapa = proximo;
    return registro || null;
  });
}

export async function salvarEquivalentesEmLoteKv(store, pares) {
  return enfileirarEscritaEq(async () => {
    const atual = await lerMapaCru(store);
    const proximo = { ...atual };
    let alterou = false;
    for (const [chave, reg] of Object.entries(pares || {})) {
      if (!chave) continue;
      const existente = proximo[chave];
      if (reg && !ehEscolhaHumanaEq(reg) && ehEscolhaHumanaEq(existente)) continue;
      if (!reg) {
        if (chave in proximo) { delete proximo[chave]; alterou = true; }
      } else {
        proximo[chave] = reg;
        alterou = true;
      }
    }
    if (alterou) await store.put('kv', CHAVE_KV_EQUIVALENTES, proximo);
    cacheMapa = proximo;
    return proximo;
  });
}
