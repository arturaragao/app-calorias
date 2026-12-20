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
 * Soma os micronutrientes de uma lista de itens do diário. `micDe(item)` devolve os dados impressos/tabela por 100 g
 * (snapshot `por100.mic` ou base). `micEstDe(item)` devolve estimativas por IA (`por100.micEstimado`), usadas
 * SOMENTE para campos ausentes no dado impresso e registradas separadamente em `estimados`.
 * Nunca sobrescreve nem mistura silenciosamente estimativa com dado impresso.
 */
export function somarMicros(
  itens,
  micDe = (it) => it.por100?.mic,
  micEstDe = (it) => it.por100?.micEstimado,
) {
  const tot = Object.fromEntries(MICROS.map(([k]) => [k, 0]));
  const estimados = Object.fromEntries(MICROS.map(([k]) => [k, 0]));
  let kcalTotal = 0, kcalCom = 0, kcalImpresso = 0, kcalEstimado = 0, temEstimativa = false;
  for (const it of itens) {
    if (it.planejado) continue;
    const k = it.n?.kcal || 0;
    kcalTotal += k;
    const mic = micDe(it);
    const est = micEstDe(it);
    if ((!mic && !est) || !it.g) continue;
    let usouImpresso = false, usouEst = false;
    for (const [c] of MICROS) {
      if (mic && mic[c] != null) {
        tot[c] += (mic[c] * it.g) / 100;
        usouImpresso = true;
      } else if (est && est[c] != null) {
        const v = (est[c] * it.g) / 100;
        tot[c] += v;
        estimados[c] += v;
        usouEst = true;
      }
    }
    if (usouImpresso || usouEst) kcalCom += k;
    if (usouImpresso) kcalImpresso += k;
    if (usouEst) { kcalEstimado += k; temEstimativa = true; }
  }
  return {
    tot,
    estimados,
    temEstimativa,
    cobertura: kcalTotal ? kcalCom / kcalTotal : 0,
    coberturaImpressa: kcalTotal ? kcalImpresso / kcalTotal : 0,
    kcalEstimado,
  };
}

/**
 * Os `n` micronutrientes com meta mais distantes dela no dia (menor fração da referência).
 * Só faz sentido com cobertura razoável; devolve [] se nenhum item tem micronutrientes.
 */
export function microsMaisDistantes(itens, sexo, idade, n = 3, micDe, micEstDe) {
  const { tot, estimados, temEstimativa, cobertura } = somarMicros(itens, micDe, micEstDe);
  if (!cobertura) return [];
  return MICROS.filter((m) => refMicro(m, sexo, idade))
    .map((m) => ({
      campo: m[0], nome: m[1], un: m[2],
      val: tot[m[0]], ref: refMicro(m, sexo, idade),
      frac: tot[m[0]] / refMicro(m, sexo, idade),
      estimado: estimados[m[0]] > 0,
    }))
    .sort((a, b) => a.frac - b.frac).slice(0, n)
    .map((x) => ({ ...x, cobertura, temEstimativa }));
}
