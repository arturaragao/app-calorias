// diary.js — lógica pura do diário: itens com snapshot de nutrientes e totais.
// Dia = { data, nomes: {refId: nome}, refeicoes: {refId: [item]} }
// item = { id, ts (lançamento), foodId, nome, fonte, g, porcao: {nome, g, qtd} | null, n: {kcal,…}, falta: [] }

import { uid, diaSemana, normalizar } from './utils.js';

export const NUTRIENTES = ['kcal', 'prot', 'carb', 'gord', 'fibra', 'sodio_mg'];

export const REFEICOES_PADRAO = [
  { id: 'cafe', nome: 'Café da manhã' },
  { id: 'almoco', nome: 'Almoço' },
  { id: 'lanche', nome: 'Lanche' },
  { id: 'jantar', nome: 'Jantar' },
  { id: 'ceia', nome: 'Ceia' },
];

/** Etiquetas do dia: [id, rótulo, ícone do sprite] (notas/etiquetas aparecem no calendário e no relatório). 'treino' ativa a meta de dia de treino. */
export const ETIQUETAS = [
  ['treino', 'Treino', 'dumbbell'], ['livre', 'Dia livre', 'pizza'], ['festa', 'Festa/restaurante', 'party-popper'],
  ['doente', 'Doente', 'thermometer'], ['viagem', 'Viagem', 'plane'], ['sono', 'Dormiu mal', 'bed'], ['plantao', 'Plantão', 'hospital'],
];
export const ehTreino = (dia) => !!dia?.tags?.includes('treino');
export const ehPlantao = (dia) => !!(dia?.prontidao?.plantao || dia?.tags?.includes('plantao'));
export const DORES_ARTICULARES = [
  ['', 'Nenhuma'], ['ombro', 'Ombro'], ['cotovelo', 'Cotovelo'],
  ['joelho', 'Joelho'], ['lombar', 'Lombar'], ['punho', 'Punho'], ['outra', 'Outra'],
];
export const FASES_CICLO = [
  ['', 'Não marcar'], ['menstrual', 'Menstrual'], ['folicular', 'Folicular'], ['lutea', 'Lútea'],
];
export function normalizarProntidao(p = {}) {
  return {
    sono: ['bom', 'medio', 'ruim'].includes(p?.sono) ? p.sono : null,
    plantao: !!p?.plantao,
    dor: String(p?.dor || ''),
    ciclo: ['menstrual', 'folicular', 'lutea'].includes(p?.ciclo) ? p.ciclo : null,
    ts: Number(p?.ts) || Date.now(),
  };
}
export const diaTeveTreino = (dia, data, workouts = []) => ehTreino(dia)
  || (Array.isArray(workouts) && workouts.some((x) => {
    const w = Array.isArray(x) ? x[1] : x;
    return w && w.data === data;
  }));
export const temAnotacao = (dia) => !!(dia?.tags?.length || dia?.nota);

export function diaVazio(data) {
  return { data, nomes: {}, refeicoes: {} };
}

/** Nutrientes do item = valor por 100 g × gramas ÷ 100 (sem arredondar). */
export function nutrientesPorGramas(food, gramas) {
  const n = {}, falta = [];
  for (const k of NUTRIENTES) {
    const v = food[k];
    if (v == null) { n[k] = 0; falta.push(k); } else n[k] = (v * gramas) / 100;
  }
  return { n, falta };
}

/** Gramas de uma quantidade em porção caseira. */
export const gramasDaPorcao = (porcao, qtd) => porcao.g * qtd;

/** Cria um item (snapshot): editar o alimento depois não altera o histórico. */
export function criarItem(food, gramas, porcao = null) {
  const { n, falta } = nutrientesPorGramas(food, gramas);
  return {
    id: uid(), ts: Date.now(), foodId: food.id, nome: food.nome, fonte: food.fonte || '',
    g: gramas, porcao, n, falta,
    por100: {
      ...Object.fromEntries(NUTRIENTES.map((k) => [k, food[k] ?? null])),
      ...(food.mic ? { mic: food.mic } : {}),
      ...(food.micEq && Object.keys(food.micEq).length ? { micEq: food.micEq } : {}),
      ...(food.equivalenteRef?.id ? { equivalenteRef: food.equivalenteRef } : {}),
      ...(food.microsEstimados && Object.keys(food.microsEstimados).length ? { micEstimado: food.microsEstimados } : {}),
      ...(food.nova != null ? { nova: food.nova } : {}),
      ...(food.grupo ? { grupo: food.grupo } : {}),
      ...(food.acucares_adicionados_g != null ? { acucares_adicionados_g: food.acucares_adicionados_g } : {}),
      ...(food.gord_trans_g != null ? { gord_trans_g: food.gord_trans_g } : {}),
      ...(food.gord_sat_g != null ? { gord_sat_g: food.gord_sat_g } : {}),
      ...(Array.isArray(food.ingredientes) && food.ingredientes.length ? { ingredientes: food.ingredientes.slice(0, 40) } : {}),
      ...(Array.isArray(food.alertas) && food.alertas.length ? { alertas: food.alertas.slice(0, 6).map((a) => ({ titulo: a.titulo, nivel: a.nivel, evidencia: a.evidencia })) } : {}),
    },
  };
}

/** Recalcula um item com nova quantidade, usando o snapshot por 100 g guardado nele. */
export function alterarQuantidade(item, gramas, porcao = null) {
  const { n, falta } = nutrientesPorGramas(item.por100, gramas);
  return { ...item, g: gramas, porcao, n, falta };
}

/** Adição rápida: kcal e macros digitados direto (sem alimento). Ausente = 0, marcado. */
export function criarItemRapido({ nome, ...valores }) {
  const n = {}, falta = [];
  for (const k of NUTRIENTES) {
    const v = valores[k];
    if (v == null || Number.isNaN(v)) { n[k] = 0; if (k === 'fibra' || k === 'sodio_mg') falta.push(k); } else n[k] = v;
  }
  return { id: uid(), foodId: null, rapido: true, nome: nome || 'Adição rápida', fonte: '', g: 0, porcao: null, n, falta, ts: Date.now() };
}

/** Cópia de itens com ids novos (copiar refeição/dia). O horário não é copiado (vale o horário padrão da refeição). */
export const copiarItens = (itens) => itens.map(({ ts, ...it }) => ({ ...structuredClone(it), id: uid() }));

// ---------- Linha do tempo (horário de cada item) ----------

/** Horário padrão (min desde 0 h) de cada refeição, para itens sem horário próprio. */
export const HORA_PADRAO_REF = { cafe: 7 * 60 + 30, almoco: 12 * 60 + 30, lanche: 16 * 60, jantar: 20 * 60, ceia: 22 * 60 };

/** Minuto do dia do item: o horário em que foi lançado, se foi lançado no próprio dia; senão o padrão da refeição. */
export function minutoDoItem(item, data, refId, ordemRef = 0) {
  if (item.ts) {
    const d = new Date(item.ts);
    const chave = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (chave === data) return d.getHours() * 60 + d.getMinutes();
  }
  return HORA_PADRAO_REF[refId] ?? 12 * 60 + ordemRef;
}

/** Itens do dia em ordem de horário: [{ refId, item, min }] (empate: ordem das refeições e dos itens). */
export function linhaDoTempo(dia, refs) {
  const out = [];
  refs.forEach((r, ir) => (dia.refeicoes[r.id] || []).forEach((item, ii) =>
    out.push({ refId: r.id, item, min: minutoDoItem(item, dia.data, r.id, ir), ir, ii })));
  return out.sort((a, b) => a.min - b.min || a.ir - b.ir || a.ii - b.ii).map(({ ir, ii, ...x }) => x);
}

/** Acrescenta os itens de `origem` (dia inteiro ou uma refeição) em `destino`. */
export function copiarPara(destino, origem, refId = null, { planejado = false } = {}) {
  const d = structuredClone(destino);
  const refs = refId ? [refId] : Object.keys(origem.refeicoes);
  let n = 0;
  for (const r of refs) {
    const itens = origem.refeicoes[r] || [];
    if (!itens.length) continue;
    (d.refeicoes[r] ||= []).push(...copiarItens(itens).map((it) => {
      if (planejado) it.planejado = true; else delete it.planejado;
      return it;
    }));
    d.nomes[r] = d.nomes[r] || origem.nomes[r];
    n += itens.length;
  }
  return { dia: d, n };
}

export function adicionarItem(dia, refId, refNome, item) {
  const d = structuredClone(dia);
  (d.refeicoes[refId] ||= []).push(item);
  d.nomes[refId] = refNome;
  return d;
}

export function removerItem(dia, refId, itemId) {
  const d = structuredClone(dia);
  const lista = d.refeicoes[refId] || [];
  const idx = lista.findIndex((i) => i.id === itemId);
  const [removido] = idx >= 0 ? lista.splice(idx, 1) : [null];
  // Se o mesmo id existia duplicado em outra refeição (ex.: bug antigo ao mover de refeição),
  // gira o id do item sobrevivente (preservando `ts` para Linha do tempo/Jejum) para que o id removido gere tombstone.
  if (removido) {
    for (const r of Object.keys(d.refeicoes || {})) {
      for (const it of d.refeicoes[r] || []) {
        if (it && it.id === itemId) {
          it.id = uid();
        }
      }
    }
  }
  return { dia: d, removido, idx };
}

/**
 * Move um item de `deRefId` para `paraRefId` sem duplicar no sync:
 * gera um novo `id` no destino (preservando `ts` original para não distorcer Linha do tempo/Jejum)
 * para que o `id` antigo vire tombstone em `_apagados`.
 */
export function moverItem(dia, deRefId, paraRefId, paraNome, itemId, itemAtualizado = null) {
  if (deRefId === paraRefId) {
    const d = itemAtualizado ? substituirItem(dia, deRefId, itemAtualizado) : structuredClone(dia);
    const movido = (d.refeicoes[deRefId] || []).find((i) => i.id === (itemAtualizado?.id || itemId)) || null;
    return { dia: d, movido };
  }
  const { dia: semOrig, removido } = removerItem(dia, deRefId, itemId);
  if (!removido) return { dia: semOrig, movido: null };
  const base = itemAtualizado ? structuredClone(itemAtualizado) : structuredClone(removido);
  const movido = { ...base, id: uid(), ts: base.ts ?? Date.now() };
  (semOrig.refeicoes[paraRefId] ||= []).push(movido);
  if (paraNome) semOrig.nomes[paraRefId] = paraNome;
  return { dia: semOrig, movido };
}

export function substituirItem(dia, refId, item) {
  const d = structuredClone(dia);
  const lista = d.refeicoes[refId] || [];
  const idx = lista.findIndex((i) => i.id === item.id);
  if (idx >= 0) lista[idx] = item;
  return d;
}

/** Soma os nutrientes; itens planejados (ainda não comidos) não entram no consumido. */
export function somar(itens) {
  const t = Object.fromEntries(NUTRIENTES.map((k) => [k, 0]));
  for (const it of itens) if (!it.planejado) for (const k of NUTRIENTES) t[k] += it.n[k] || 0;
  return t;
}

export const totalRefeicao = (dia, refId) => somar(dia.refeicoes[refId] || []);
export const totalDia = (dia) => somar(Object.values(dia.refeicoes).flat());

/** Algum item do dia tem nutriente ausente na fonte? (para marcar o total como parcial) */
export function camposFaltando(itens) {
  const s = new Set();
  for (const it of itens) for (const k of it.falta || []) s.add(k);
  return [...s];
}

/** Refeições a exibir: as configuradas + as antigas que ainda tenham itens no dia. */
export function refeicoesDoDia(dia, configuradas) {
  const lista = configuradas.map((r) => ({ ...r }));
  for (const id of Object.keys(dia.refeicoes)) {
    if (!lista.some((r) => r.id === id) && dia.refeicoes[id].length) lista.push({ id, nome: dia.nomes[id] || 'Refeição' });
  }
  return lista;
}

// ---------- Refeições salvas ("meu café de sempre") ----------

/** Cria uma refeição salva a partir dos itens (snapshot, sem ids). */
export function criarRefeicaoSalva(nome, itens) {
  return { id: uid(), nome, itens: itens.map(({ id, ...resto }) => structuredClone(resto)), criada: Date.now() };
}

/** Lança todos os itens de uma refeição salva na refeição `refId` do dia (ids novos). */
export function lancarSalva(dia, refId, refNome, salva) {
  let d = dia;
  for (const it of salva.itens) d = adicionarItem(d, refId, refNome, { ...structuredClone(it), id: uid(), ts: Date.now() });
  return d;
}

// ---------- Sugestões pelo horário ----------

/**
 * O que costuma ser lançado nesta refeição: alimentos (com foodId) nos diários dados, por frequência
 * (desempate: mais recente). Devolve [{ foodId, vezes, ultima: { g, porcao } }].
 */
export function sugestoesRefeicao(diarios, refId, max = 6) {
  const cont = new Map();
  const ordenados = [...diarios].sort((a, b) => (a.data < b.data ? -1 : 1));
  for (const d of ordenados) {
    for (const it of d.refeicoes[refId] || []) {
      if (!it.foodId || it.planejado) continue;
      const c = cont.get(it.foodId) || { foodId: it.foodId, vezes: 0, data: '', ultima: null };
      c.vezes++; c.data = d.data; c.ultima = { g: it.g, porcao: it.porcao };
      cont.set(it.foodId, c);
    }
  }
  return [...cont.values()].filter((c) => c.vezes >= 2)
    .sort((a, b) => b.vezes - a.vezes || (a.data < b.data ? 1 : -1)).slice(0, max)
    .map(({ data, ...c }) => c);
}

// ---------- Proteína por refeição ----------
// Alvo por refeição ≈ 0,4 g/kg (Schoenfeld BJ, Aragon AA. J Int Soc Sports Nutr 2018;15:10),
// distribuído em ≥ 4 refeições para maximizar a síntese proteica muscular.
export const PROT_G_KG_REFEICAO = 0.4;
export const alvoProteinaRefeicao = (peso) => Math.round(PROT_G_KG_REFEICAO * (peso || 0));

// ---------- Parcela de cada refeição no dia (painel da refeição e Chef) ----------
// Padrão crononutrição editável em Configurações: café 25%, almoço 35%, lanche 20%, jantar 20%; ceia opcional (0%).
export const DIST_PADRAO = { cafe: 25, almoco: 35, lanche: 20, jantar: 20, ceia: 0 };

/** Frações (somam 1) por refeição. Personalizada > padrão; refeições sem valor dividem a sobra igualmente. */
export function distribuicaoRefeicoes(refs, personal = {}) {
  const val = refs.map((r) => (personal?.[r.id] != null && personal[r.id] !== '' ? Number(personal[r.id]) : (DIST_PADRAO[r.id] ?? null)));
  const conhecidos = val.filter((v) => v != null && Number.isFinite(v)).reduce((s, v) => s + Math.max(0, v), 0);
  const semValor = val.filter((v) => v == null || !Number.isFinite(v)).length;
  const resto = semValor ? Math.max(0, 100 - conhecidos) / semValor || 100 / refs.length : 0;
  const brutos = val.map((v) => (v == null || !Number.isFinite(v) ? resto : Math.max(0, v)));
  const soma = brutos.reduce((s, v) => s + v, 0) || 1;
  return Object.fromEntries(refs.map((r, i) => [r.id, brutos[i] / soma]));
}

/**
 * Escolhe a próxima refeição pelo horário atual (`hora`, 0–23):
 * se a refeição do horário ainda está vazia, ela mesma; senão a próxima refeição vazia com fração > 0.
 */
export function proximaRefeicao(dia, refs = REFEICOES_PADRAO, { hora = new Date().getHours(), dist = null, modoPlantao = false } = {}) {
  if (!refs.length) return null;
  const plantao = modoPlantao || ehPlantao(dia);
  const ordem = refs.map((r) => r.id);
  const temItens = (id) => (dia?.refeicoes?.[id] || []).some((i) => !i.planejado);
  const ativa = (id) => !dist || (dist[id] ?? 0) > 0;
  if (plantao) {
    const escolhida = ordem.find((id) => !temItens(id) && ativa(id))
      || ordem.find((id) => !temItens(id))
      || ordem.findLast?.((id) => ativa(id))
      || ordem.at(-1);
    return refs.find((r) => r.id === escolhida) || refs[0];
  }
  const idHora = hora < 10 ? 'cafe' : hora < 15 ? 'almoco' : hora < 18 ? 'lanche' : hora < 22 ? 'jantar' : 'ceia';
  const ini = Math.max(0, ordem.indexOf(refs.find((r) => r.id === idHora)?.id));
  const candidatos = ordem.slice(ini);
  const escolhida = candidatos.find((id) => !temItens(id) && ativa(id))
    || candidatos.find((id) => !temItens(id))
    || ordem.find((id) => !temItens(id) && ativa(id))
    || ordem[ini];
  return refs.find((r) => r.id === escolhida) || refs[0];
}

/**
 * Porção-alvo (kcal e macros) de uma refeição específica pela distribuição configurada do dia.
 * Se `restante` for passado e `usarRestante` for verdadeiro, limita pela sobra do dia sem zerar o alvo mínimo.
 */
export function alvoRefeicao(meta, refs, dist, refId, restante = null) {
  const mapa = dist && typeof dist === 'object' ? dist : distribuicaoRefeicoes(refs || REFEICOES_PADRAO);
  const frac = Math.max(0, Number(mapa[refId]) || 0);
  const baseKcal = Math.max(0, Number(meta?.kcal) || 0) * frac;
  const baseProt = Math.max(0, Number(meta?.prot) || 0) * frac;
  const baseCarb = Math.max(0, Number(meta?.carb) || 0) * frac;
  const baseGord = Math.max(0, Number(meta?.gord) || 0) * frac;
  const r = restante && typeof restante === 'object' ? restante : null;
  return {
    fracao: frac,
    pct: Math.round(frac * 100),
    kcal: Math.round(r ? Math.min(Math.max(0, r.kcal || 0), baseKcal || Math.max(0, r.kcal || 0)) : baseKcal),
    prot: Math.round((r ? Math.min(Math.max(0, r.prot || 0), baseProt || Math.max(0, r.prot || 0)) : baseProt) * 10) / 10,
    carb: Math.round((r ? Math.min(Math.max(0, r.carb || 0), baseCarb || Math.max(0, r.carb || 0)) : baseCarb) * 10) / 10,
    gord: Math.round((r ? Math.min(Math.max(0, r.gord || 0), baseGord || Math.max(0, r.gord || 0)) : baseGord) * 10) / 10,
    cheia: {
      kcal: Math.round(baseKcal),
      prot: Math.round(baseProt * 10) / 10,
      carb: Math.round(baseCarb * 10) / 10,
      gord: Math.round(baseGord * 10) / 10,
    },
  };
}

// ---------- Itens planejados (Pacote 12) ----------

/** Confirma um item planejado ("comi"): passa a contar, com o horário de agora. */
export function confirmarPlanejado(dia, refId, itemId) {
  const d = structuredClone(dia);
  const it = (d.refeicoes[refId] || []).find((i) => i.id === itemId);
  if (it) { delete it.planejado; it.ts = Date.now(); }
  return d;
}

/** Há algo de fato consumido no dia (planejados não contam como registro). */
export const temConsumo = (dia) => Object.values(dia?.refeicoes || {}).some((l) => l.some((i) => !i.planejado));

/** Datas de `ini` a `fim` (inclusive) cujo dia da semana (0 = segunda) está em `dias`. Máximo 62 datas. */
export function datasNoIntervalo(ini, fim, dias = [0, 1, 2, 3, 4, 5, 6]) {
  const out = [];
  const d = new Date(ini + 'T12:00'), f = new Date(fim + 'T12:00');
  while (d <= f && out.length < 62) {
    const ch = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (dias.includes((d.getDay() + 6) % 7)) out.push(ch);
    d.setDate(d.getDate() + 1);
  }
  return out;
}

// ---------- Sugestões por horário e registro em lote (v46) ----------

/** Distância circular em horas (0–12) entre duas horas do dia (0–23). */
const distHora = (a, b) => {
  const d = Math.abs(a - b) % 24;
  return Math.min(d, 24 - d);
};

/**
 * Ranking dos alimentos mais registrados na janela de ±janelaH horas ao redor de `horaAtual`
 * nos últimos `diasMax` dias. Usa o horário local do lançamento (item.ts); ignora planejados.
 * Devolve [{ foodId, vezes, ultimoTs }].
 */
export function sugestoesPorHorario(diarios, horaAtual = new Date().getHours(), { janelaH = 1, diasMax = 30, hoje = null, limite = 6 } = {}) {
  if (!Array.isArray(diarios) || !diarios.length) return [];
  const hRef = ((Number(horaAtual) % 24) + 24) % 24;
  let dataMin = null;
  if (hoje) {
    const dt = new Date(hoje + 'T12:00');
    dt.setDate(dt.getDate() - diasMax);
    dataMin = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }
  const mapa = new Map();
  for (const d of diarios) {
    if (!d?.refeicoes) continue;
    if (dataMin && d.data && d.data < dataMin) continue;
    if (hoje && d.data && d.data > hoje) continue;
    for (const itens of Object.values(d.refeicoes)) {
      for (const it of itens) {
        if (!it?.foodId || it.planejado || !it.ts) continue;
        const hItem = new Date(it.ts).getHours();
        if (distHora(hItem, hRef) > janelaH) continue;
        const reg = mapa.get(it.foodId) || { foodId: it.foodId, vezes: 0, ultimoTs: 0 };
        reg.vezes++;
        if (it.ts > reg.ultimoTs) reg.ultimoTs = it.ts;
        mapa.set(it.foodId, reg);
      }
    }
  }
  return [...mapa.values()]
    .sort((a, b) => b.vezes - a.vezes || b.ultimoTs - a.ultimoTs)
    .slice(0, limite);
}

/**
 * Soma nutrientes da seleção em lote e gera os itens prontos para gravar.
 * selecao: Iterable/Array de { food, g, porcao? }.
 */
export function resumoLote(selecao) {
  const arr = [...(selecao || [])];
  const itens = [];
  let kcal = 0, prot = 0, carb = 0, gord = 0;
  for (const e of arr) {
    if (!e?.food) continue;
    const item = criarItem(e.food, e.g ?? 100, e.porcao ?? null);
    itens.push(item);
    kcal += item.n.kcal || 0;
    prot += item.n.prot || 0;
    carb += item.n.carb || 0;
    gord += item.n.gord || 0;
  }
  return { count: itens.length, kcal, prot, carb, gord, itens };
}

/** Grava todos os itens do lote de uma vez na refeição alvo (puro: devolve novo dia). */
export function aplicarLoteNoDia(dia, refId, refNome, itens) {
  const d = structuredClone(dia);
  if (!itens?.length) return d;
  (d.refeicoes[refId] ||= []).push(...itens);
  d.nomes[refId] = refNome;
  return d;
}

// ---------- Aviso discreto de sódio alto (OMS: < 2.000 mg/dia) ----------

export const LIMITE_SODIO_MG = 2000;

/**
 * Detecta quando o lançamento faz o total de sódio do dia cruzar de <= limite para > limite.
 * Devolve { passou: true, antes, total, limite, responsavel, sodioItem } ou null.
 */
export function verificarSodioAlto(diaAntes, diaDepois, { limite = LIMITE_SODIO_MG, adicionados = [] } = {}) {
  const antes = diaAntes ? totalDia(diaAntes).sodio_mg : 0;
  const depois = diaDepois ? totalDia(diaDepois).sodio_mg : 0;
  if (!(depois > limite) || antes > limite) return null;
  const candidatos = (Array.isArray(adicionados) ? adicionados : [adicionados]).filter((it) => it && !it.planejado);
  candidatos.sort((a, b) => (b.n?.sodio_mg || 0) - (a.n?.sodio_mg || 0));
  const top = candidatos[0] || null;
  return {
    passou: true,
    antes,
    total: depois,
    limite,
    responsavel: top ? String(top.nome || '').split(',')[0].trim() : '',
    sodioItem: top ? (top.n?.sodio_mg || 0) : 0,
  };
}

/** Formata o texto curto e discreto do aviso de sódio. */
export function mensagemAlertaSodio(alerta) {
  if (!alerta?.passou) return '';
  const fmt = (v) => Math.round(v).toLocaleString('pt-BR');
  const base = `Sódio passou de ${fmt(alerta.limite)} mg (${fmt(alerta.total)} mg)`;
  return alerta.responsavel ? `${base} — ${alerta.responsavel}` : base;
}

// ---------- Pulsos proteicos (limiar de leucina) ----------
/** Conta quantas refeições do dia atingiram o limiar de proteína (~0,35 g/kg, entre 25 e 40 g) para síntese proteica. */
export function calcularPulsosProteicos(dia, refs = REFEICOES_PADRAO, { pesoKg = 0, metaProt = 0 } = {}) {
  const limiarG = pesoKg > 0 ? Math.min(40, Math.max(25, Math.round(pesoKg * 0.35))) : 25;
  const metaPulsos = metaProt > 0 ? Math.min(5, Math.max(3, Math.round(metaProt / limiarG))) : 4;
  const detalhes = (refs || []).map((r) => {
    const prot = (dia?.refeicoes?.[r.id] || [])
      .filter((it) => it && !it.planejado)
      .reduce((s, it) => s + (Number(it.n?.prot) || 0), 0);
    return { refId: r.id, nome: r.nome, prot: Math.round(prot * 10) / 10, atingiu: prot >= limiarG };
  });
  const atingidos = detalhes.filter((d) => d.atingiu).length;
  return { atingidos, metaPulsos, limiarG, detalhes };
}

// ---------- Itens recorrentes (1 toque por dia da semana) ----------
export function criarRecorrenteDeItem(item, { refId = 'cafe', diasSemana = [0, 1, 2, 3, 4, 5, 6] } = {}) {
  const dias = [...new Set((Array.isArray(diasSemana) ? diasSemana : []).map(Number).filter((d) => d >= 0 && d <= 6))].sort((a, b) => a - b);
  return {
    id: 'rec-' + uid(),
    nome: String(item?.nome || '').trim(),
    foodId: item?.foodId || null,
    fonte: item?.fonte || null,
    g: Number(item?.g) || 100,
    porcao: item?.porcao ? structuredClone(item.porcao) : null,
    n: structuredClone(item?.n || {}),
    por100: item?.por100 ? structuredClone(item.por100) : null,
    rapido: !!item?.rapido,
    refId: refId || 'cafe',
    diasSemana: dias.length ? dias : [0, 1, 2, 3, 4, 5, 6],
    ativo: true,
    ts: Date.now(),
  };
}

export function recorrentesDoDia(recorrentes = [], data, dia = null) {
  if (!Array.isArray(recorrentes) || !data) return [];
  const ds = diaSemana(data);
  const todosDoDia = Object.entries(dia?.refeicoes || {}).flatMap(([refId, itens]) =>
    (itens || []).filter((it) => it && !it.planejado).map((it) => ({ refId, it })),
  );
  return recorrentes
    .filter((r) => r && r.ativo !== false && Array.isArray(r.diasSemana) && r.diasSemana.includes(ds))
    .map((r) => {
      const nomeNorm = normalizar(r.nome || '');
      const jaLancado = todosDoDia.some(({ refId, it }) => {
        if (it.recorrenteId && it.recorrenteId === r.id) return true;
        if (refId !== r.refId) return false;
        if (r.foodId && it.foodId && it.foodId === r.foodId) return true;
        return nomeNorm && normalizar(it.nome || '') === nomeNorm;
      });
      return { ...r, jaLancado };
    });
}

export function criarItemDeRecorrente(rec) {
  return {
    id: uid(),
    recorrenteId: rec.id,
    ts: Date.now(),
    foodId: rec.foodId || null,
    fonte: rec.fonte || (rec.rapido ? 'Recorrente' : null),
    nome: rec.nome,
    g: Number(rec.g) || 100,
    porcao: rec.porcao ? structuredClone(rec.porcao) : null,
    n: structuredClone(rec.n || {}),
    por100: rec.por100 ? structuredClone(rec.por100) : null,
    rapido: !!rec.rapido,
  };
}
