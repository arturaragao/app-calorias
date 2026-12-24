// nutri-plus.js — lógica pura da Nutrição 2.0:
// despensa/geladeira, análise de saúde e micronutrientes (7d/30d), compras inteligentes,
// gerador offline de refeições com o que há em casa e memória de porções corrigidas na foto.

import { MICROS, refMicro, somarMicros, obterRegistroEquivalente } from './micros.js';
import { qualidadeDia, alimentosRicos, novaDoItem, classificarUltraprocessado } from './nutricao.js';
import { calcularAjusteAguaClima } from './clima.js';
import { normalizar, diaSemana, somarDias } from './utils.js';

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

// ---------- Meta de água baseada em evidência (EFSA 2010) ----------
/**
 * Calcula meta diária de água segundo EFSA (Scientific Opinion on Dietary Reference Values for Water, 2010):
 * - Água total (bebidas + alimentos): 2.500 mL/dia (homens) e 2.000 mL/dia (mulheres).
 * - ~20% vem dos alimentos; ~80% deve vir de água e outras bebidas.
 * - Ajuste leve por peso (ref. 70 kg H / 60 kg M: ±25 mL total/kg, teto ±600 mL).
 * - Ajuste opcional por treino do dia (+500 mL bebida) e calor (+400 mL bebida).
 */
export function metaAguaEFSA({ sexo = 'M', pesoKg = 0, treino = false, calor = false, clima = null } = {}) {
  const fem = String(sexo || 'M').toUpperCase() === 'F';
  const baseTotal = fem ? 2000 : 2500;
  const refPeso = fem ? 60 : 70;
  const peso = Number(pesoKg) || 0;
  const ajustePesoBruto = peso >= 30 && peso <= 250 ? Math.round((peso - refPeso) * 25) : 0;
  const ajustePesoMl = Math.max(-600, Math.min(600, ajustePesoBruto));
  const totalMl = Math.max(1500, Math.min(4500, baseTotal + ajustePesoMl));
  const alimentosMl = Math.round(totalMl * 0.2);
  const bebidaBaseMl = Math.round((totalMl * 0.8) / 50) * 50;
  const ajusteTreinoMl = treino ? 500 : 0;
  const climaInfo = clima ? calcularAjusteAguaClima(clima, { treino }) : null;
  const ajusteCalorMl = climaInfo ? climaInfo.ajusteMl : (calor ? 400 : 0);
  const metaBebidaMl = Math.round((bebidaBaseMl + ajusteTreinoMl + ajusteCalorMl) / 50) * 50;
  const extras = [];
  if (ajustePesoMl !== 0) extras.push(`${ajustePesoMl > 0 ? '+' : ''}${Math.round(ajustePesoMl * 0.8)} ml peso`);
  if (treino) extras.push('+500 ml treino');
  if (climaInfo) {
    extras.push(climaInfo.ajusteMl > 0
      ? `+${climaInfo.ajusteMl} ml suor (${climaInfo.resumo})`
      : `${climaInfo.resumo} (ameno)`);
  } else if (calor) {
    extras.push('+400 ml calor');
  }
  const explicacao = `EFSA: ${(baseTotal / 1000).toLocaleString('pt-BR')} L/dia total (~20% dos alimentos = ${(alimentosMl / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} L)${extras.length ? ` · ${extras.join(' · ')}` : ''}.`;
  return {
    totalMl,
    alimentosMl,
    bebidaBaseMl,
    ajustePesoMl,
    ajusteTreinoMl,
    ajusteCalorMl,
    clima: climaInfo,
    metaBebidaMl,
    explicacao,
    fonte: climaInfo ? 'EFSA 2010 + Clima local' : 'EFSA 2010',
  };
}

// ---------- Diversidade de plantas (~30 tipos diferentes/semana) ----------

const RX_PLANTA_GRUPO = /(verdura|hortali|fruta|leguminos|nozes|semente)/i;
const RX_PLANTA_EXCLUIR = /\b(arroz branco|arroz tipo 1|arroz polido|farinha refinada|farinha de trigo|acucar|sugar|refrigerante|suco de caixa|biscoito|bolacha|pao frances|pao de forma|macarrao|salgadinho|chocolate ao leite|margarina|oleo de soja|frango|carne|peixe|ovo|leite|iogurte|queijo|manteiga|whey|bacon|presunto|salsicha|linguica|mortadela|geleia|compota|em calda|polvilho|tapioca|fast food)\b/;
const RX_CEREAL_INTEGRAL = /\b(integral|aveia|quinoa|chia|linhaca|centeio|cevada|amaranto|sorgo|trigo sarraceno|arroz negro|arroz vermelho|arroz selvagem|farelo de aveia|farelo de trigo|germe de trigo|milho verde|milho cozido)\b/;
const RX_PLANTA_NOME = /\b(abacate|abacaxi|abobora|abobrinha|acafrao|acelga|acerola|agriao|aipo|alcachofra|alecrim|alface|alho|amaranto|ameixa|amendoa|amendoim|amora|araca|arroz integral|arroz negro|arroz vermelho|arroz selvagem|aspargo|aveia|banana|batata|berinjela|beterraba|brocolis|caju|camomila|canela|caqui|carambola|cardamomo|castanha|cebola|cebolinha|cenoura|centeio|cevada|chia|chicoria|chuchu|coentro|cogumelo|cominho|couve|cravo|cupuacu|curcuma|damasco|erva doce|ervilha|escarola|espinafre|feijao|figo|framboesa|gengibre|gergelim|goiaba|grao de bico|hortela|inhame|jabuticaba|jaca|jilo|kiwi|laranja|lentilha|limao|linhaca|louro|maca|mamao|mandioca|mandioquinha|manga|manjericao|maracuja|melancia|melao|milho|mirtilo|morango|nabo|nozes|noz moscada|noz|oregano|palmito|paprica|pepino|pera|pessego|pimenta|pimentao|pistache|pitaya|quiabo|quinoa|rabanete|repolho|roma|rucula|salsa|salsinha|semente|soja|sorgo|tamarindo|tangerina|tomate|tomilho|trigo sarraceno|uva|vagem)\b/;

function nomeBasePlanta(nome = '', grupo = '', fonte = '') {
  const n = limparNome(String(nome || '').split(',')[0].split('—')[0].trim());
  const nCompleto = limparNome(String(nome || ''));
  if (!n || n.length < 3) return null;
  const grp = String(grupo || '');
  const fnt = String(fonte || '').toUpperCase();
  // Ignora grupos explicitamente não vegetais
  if (/(carne|pescado|ovo|leite|gordura|acucarad|fast food)/i.test(grp)) return null;
  // Cereais refinados não contam; integrais sim
  if (/cereal/i.test(grp) && !RX_CEREAL_INTEGRAL.test(nCompleto)) return null;
  if (RX_PLANTA_EXCLUIR.test(nCompleto) && !RX_CEREAL_INTEGRAL.test(nCompleto) && !/\b(castanha|amendoim|nozes|amendoa|pistache|chia|linhaca|gergelim)\b/.test(nCompleto)) return null;
  const match = nCompleto.match(RX_PLANTA_NOME);
  if (match) return match[1];
  // Alimentos da TACO/TBCA nos grupos vegetais contam mesmo se o nome não estiver na lista literal
  const ehTabela = fnt === 'TACO' || fnt === 'TBCA' || !fnt;
  if (ehTabela && RX_PLANTA_GRUPO.test(grp) && !/(refinad|acucar|biscoit|bolo|doce|suco em po|nectar)/.test(nCompleto)) {
    return n.split(' ').slice(0, 2).join(' ');
  }
  return null;
}

/** Conta tipos distintos de plantas consumidas (meta de referência: ~30/semana para saúde intestinal). */
export function contarDiversidadePlantas(itens = [], foodById = new Map(), nDias = 7) {
  const set = new Set();
  for (const it of itens) {
    if (!it || it.planejado) continue;
    const f = it.foodId && foodById?.get ? foodById.get(it.foodId) : null;
    const fonte = f?.fonte || it.fonte || '';
    const grupo = f?.grupo || it.grupo || it.por100?.grupo || '';
    const chave = nomeBasePlanta(f?.nome || it.nome || '', grupo, fonte);
    if (chave) set.add(chave);
  }
  const lista = [...set].sort();
  const unicas = lista.length;
  const semanaEst = nDias > 0 ? Math.min(80, Math.round((unicas / Math.max(1, nDias)) * 7)) : unicas;
  return {
    plantasUnicas: unicas,
    plantasSemanaEst: nDias <= 7 ? unicas : semanaEst,
    plantasLista: lista.slice(0, 35),
    metaSemana: 30,
  };
}

/** Plantas distintas na semana calendário (segunda–domingo) que contém `dataRef`. */
export function plantasDaSemana(diarios = [], dataRef, foodById = new Map()) {
  const ini = somarDias(dataRef, -diaSemana(dataRef));
  const fim = somarDias(ini, 6);
  const itens = [];
  for (const d of diarios || []) {
    if (!d?.data || d.data < ini || d.data > fim) continue;
    for (const lista of Object.values(d.refeicoes || {})) {
      for (const it of lista || []) if (!it?.planejado) itens.push(it);
    }
  }
  return { ...contarDiversidadePlantas(itens, foodById, 7), ini, fim };
}

// ---------- Trocas práticas locais ("trocar isto por aquilo") ----------

export function gerarTrocasLocais(analise, itens = [], foodById = new Map()) {
  const trocas = [];
  const vistos = new Set();
  const add = (tirar, colocar, motivo) => {
    const k = limparNome(tirar);
    if (!k || vistos.has(k) || trocas.length >= 6) return;
    vistos.add(k);
    trocas.push({ tirar, colocar, motivo });
  };
  for (const it of itens) {
    if (!it || it.planejado) continue;
    const f = it.foodId ? foodById.get(it.foodId) : null;
    const nome = String(it.nome || '').split(',')[0].trim();
    const nm = limparNome(nome);
    const clUltra = classificarUltraprocessado(it, f);
    if (clUltra && clUltra.nivel !== 'bom') {
      add(nome, 'Versão minimamente processada (NOVA 1) ou preparo caseiro', `${clUltra.rotulo}: ${clUltra.resumo}`);
      continue;
    }
    if (/(presunto|mortadela|salsicha|linguica|salame|bacon|peito de peru)/.test(nm)) {
      add(nome, 'Frango desfiado, ovo cozido ou atum natural', 'Embutido: sódio alto e classificação IARC grupo 1');
    } else if (/(refrigerante|suco de caixinha|nectar|achocolatado)/.test(nm)) {
      add(nome, 'Água com gás e limão, ou fruta inteira', 'Açúcar livre sem fibra');
    } else if (/(pao frances|pao de forma branco|biscoito recheado|wafer)/.test(nm)) {
      add(nome, 'Aveia, pão integral 100% ou raiz cozida (batata-doce/inhame)', 'Mais fibra para glicemia e intestino');
    } else if ((it.por100?.sodio_mg ?? f?.sodio_mg ?? 0) >= 600) {
      add(nome, 'Versão com menos sal ou temperos naturais (alho, ervas, limão)', `Sódio alto (${Math.round(it.por100?.sodio_mg ?? f?.sodio_mg)} mg/100 g)`);
    } else if ((it.por100?.gord_sat_g ?? f?.gord_sat_g ?? 0) >= 10) {
      add(nome, 'Azeite de oliva extravirgem, abacate ou castanhas', 'Trocar saturada por insaturada protege LDL');
    }
  }
  if (!trocas.length && analise?.fibraMedia < 25) {
    add('Carboidrato refinado em 1 refeição', 'Aveia, feijão, lentilha ou psyllium', 'Ajuda a atingir 25–38 g/dia de fibra');
  }
  if (!trocas.length && analise?.sodioMedio > 2000) {
    add('Temperos prontos e embutidos', 'Alho, cebola, limão, cúrcuma e ervas frescas', 'Reduzir sódio para < 2 g/dia (OMS)');
  }
  return trocas;
}

// ---------- Exames de laboratório (Corpo › Exames, salvo em kv 'exames') ----------

export const ANALITOS_EXAMES = [
  { id: 'glicemia_jejum', nome: 'Glicemia de jejum', grupo: 'Metabolismo e lipídios', unidade: 'mg/dL', refMin: 70, refMax: 99, max: 600 },
  { id: 'hba1c', nome: 'HbA1c', grupo: 'Metabolismo e lipídios', unidade: '%', refMin: 4.0, refMax: 5.6, max: 20 },
  { id: 'colesterol_total', nome: 'Colesterol total', grupo: 'Metabolismo e lipídios', unidade: 'mg/dL', refMin: null, refMax: 190, max: 1000 },
  { id: 'ldl', nome: 'LDL', grupo: 'Metabolismo e lipídios', unidade: 'mg/dL', refMin: null, refMax: 130, max: 800 },
  { id: 'hdl', nome: 'HDL', grupo: 'Metabolismo e lipídios', unidade: 'mg/dL', refMin: 40, refMinF: 50, refMax: null, max: 250 },
  { id: 'nao_hdl', nome: 'Não-HDL', grupo: 'Metabolismo e lipídios', unidade: 'mg/dL', refMin: null, refMax: 160, max: 800 },
  { id: 'triglicerideos', nome: 'Triglicerídeos', grupo: 'Metabolismo e lipídios', unidade: 'mg/dL', refMin: null, refMax: 150, max: 3000 },
  { id: 'tgo', nome: 'TGO (AST)', grupo: 'Fígado e rins', unidade: 'U/L', refMin: null, refMax: 40, max: 2000 },
  { id: 'tgp', nome: 'TGP (ALT)', grupo: 'Fígado e rins', unidade: 'U/L', refMin: null, refMax: 41, max: 2000 },
  { id: 'ggt', nome: 'GGT', grupo: 'Fígado e rins', unidade: 'U/L', refMin: null, refMax: 60, max: 2000 },
  { id: 'creatinina', nome: 'Creatinina', grupo: 'Fígado e rins', unidade: 'mg/dL', refMin: 0.7, refMinF: 0.6, refMax: 1.3, refMaxF: 1.1, max: 20 },
  { id: 'acido_urico', nome: 'Ácido úrico', grupo: 'Fígado e rins', unidade: 'mg/dL', refMin: 3.4, refMinF: 2.4, refMax: 7.0, refMaxF: 5.7, max: 25 },
  { id: 'vitamina_d', nome: 'Vitamina D (25-OH)', grupo: 'Vitaminas e ferro', unidade: 'ng/mL', refMin: 20, refMax: 60, max: 300 },
  { id: 'b12', nome: 'Vitamina B12', grupo: 'Vitaminas e ferro', unidade: 'pg/mL', refMin: 200, refMax: 900, max: 5000 },
  { id: 'ferritina', nome: 'Ferritina', grupo: 'Vitaminas e ferro', unidade: 'ng/mL', refMin: 30, refMinF: 15, refMax: 400, refMaxF: 150, max: 5000 },
  { id: 'ferro', nome: 'Ferro sérico', grupo: 'Vitaminas e ferro', unidade: 'µg/dL', refMin: 65, refMinF: 50, refMax: 175, refMaxF: 170, max: 1000 },
  { id: 'tsh', nome: 'TSH', grupo: 'Tireoide, inflamação e eletrólitos', unidade: 'µUI/mL', refMin: 0.4, refMax: 4.0, max: 150 },
  { id: 'pcr_us', nome: 'PCR-us', grupo: 'Tireoide, inflamação e eletrólitos', unidade: 'mg/L', refMin: null, refMax: 3.0, max: 200 },
  { id: 'sodio', nome: 'Sódio', grupo: 'Tireoide, inflamação e eletrólitos', unidade: 'mEq/L', refMin: 136, refMax: 145, max: 200 },
  { id: 'potassio', nome: 'Potássio', grupo: 'Tireoide, inflamação e eletrólitos', unidade: 'mEq/L', refMin: 3.5, refMax: 5.1, max: 12 },
];

export const ANALITO_POR_ID = Object.fromEntries(ANALITOS_EXAMES.map((a) => [a.id, a]));

export function referenciaPadraoAnalito(def, sexo = 'M') {
  const fem = String(sexo || 'M').toUpperCase() === 'F';
  return {
    unidade: def.unidade,
    refMin: fem && def.refMinF !== undefined ? def.refMinF : (def.refMin ?? null),
    refMax: fem && def.refMaxF !== undefined ? def.refMaxF : (def.refMax ?? null),
  };
}

export function avaliarStatusExame(valor, refMin, refMax) {
  const v = Number(valor);
  if (!Number.isFinite(v)) return 'sem_ref';
  if (refMax != null && Number.isFinite(Number(refMax)) && v > Number(refMax)) return 'alto';
  if (refMin != null && Number.isFinite(Number(refMin)) && v < Number(refMin)) return 'baixo';
  if (refMin == null && refMax == null) return 'sem_ref';
  return 'normal';
}

/** Valida e normaliza um registro de exame laboratorial antes de salvar em kv 'exames'. */
export function normalizarRegistroExame(entrada, sexo = 'M') {
  const data = String(entrada?.data || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return { ok: false, erro: 'Informe uma data válida (AAAA-MM-DD).' };
  const [ano, mes, dia] = data.split('-').map(Number);
  const dtChk = new Date(ano, mes - 1, dia);
  if (dtChk.getFullYear() !== ano || dtChk.getMonth() !== mes - 1 || dtChk.getDate() !== dia) {
    return { ok: false, erro: 'Data de exame inválida.' };
  }
  const brutos = entrada?.valores && typeof entrada.valores === 'object' ? entrada.valores : {};
  const valores = {};
  const erros = [];
  for (const def of ANALITOS_EXAMES) {
    const raw = brutos[def.id];
    if (raw == null || raw === '') continue;
    const obj = typeof raw === 'object' ? raw : { valor: raw };
    if (obj.valor == null || obj.valor === '') continue;
    const v = Number(String(obj.valor).replace(',', '.'));
    if (!Number.isFinite(v) || v < 0 || v > def.max) {
      erros.push(`${def.nome}: valor inválido (${obj.valor}).`);
      continue;
    }
    const pad = referenciaPadraoAnalito(def, sexo);
    const parseLim = (x, fallback) => {
      if (x === '' || x === undefined) return fallback;
      if (x === null) return null;
      const n = Number(String(x).replace(',', '.'));
      return Number.isFinite(n) && n >= 0 && n <= def.max * 2 ? n : fallback;
    };
    const refMin = parseLim(obj.refMin, pad.refMin);
    const refMax = parseLim(obj.refMax, pad.refMax);
    if (refMin != null && refMax != null && refMin > refMax) {
      erros.push(`${def.nome}: faixa de referência inválida (mínimo > máximo).`);
      continue;
    }
    const unidade = String(obj.unidade ?? pad.unidade).trim().slice(0, 20) || pad.unidade;
    valores[def.id] = {
      valor: Math.round(v * 1000) / 1000,
      unidade,
      refMin,
      refMax,
    };
  }
  if (erros.length) return { ok: false, erro: erros[0], erros };
  if (!Object.keys(valores).length) return { ok: false, erro: 'Preencha pelo menos um resultado de exame.' };
  return {
    ok: true,
    registro: {
      id: String(entrada?.id || `ex-${data}-${Math.random().toString(36).slice(2, 7)}`).slice(0, 50),
      data,
      obs: String(entrada?.obs || '').trim().slice(0, 300),
      valores,
      criadoEm: Number(entrada?.criadoEm) || Date.now(),
    },
  };
}

/** Retorna o último valor registrado de cada analito (com data, unidade, ref e status). */
export function ultimosValoresExames(registros = [], sexo = 'M') {
  const ordenados = [...(Array.isArray(registros) ? registros : [])]
    .filter((r) => r && r.data && r.valores)
    .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : (a.criadoEm || 0) - (b.criadoEm || 0)));
  const out = {};
  for (const reg of ordenados) {
    for (const [id, v] of Object.entries(reg.valores)) {
      const def = ANALITO_POR_ID[id];
      if (!def || v == null || !Number.isFinite(Number(v.valor))) continue;
      const pad = referenciaPadraoAnalito(def, sexo);
      const refMin = v.refMin !== undefined ? v.refMin : pad.refMin;
      const refMax = v.refMax !== undefined ? v.refMax : pad.refMax;
      out[id] = {
        id,
        nome: def.nome,
        data: reg.data,
        valor: Number(v.valor),
        unidade: v.unidade || pad.unidade,
        refMin,
        refMax,
        status: avaliarStatusExame(v.valor, refMin, refMax),
      };
    }
  }
  return out;
}

/** Série temporal ordenada de um analito para gráfico simples. */
export function serieAnalitoExames(registros = [], analitoId, sexo = 'M') {
  const def = ANALITO_POR_ID[analitoId];
  if (!def) return { def: null, pontos: [] };
  const pad = referenciaPadraoAnalito(def, sexo);
  const pontos = [...(Array.isArray(registros) ? registros : [])]
    .filter((r) => r?.data && r.valores?.[analitoId] && Number.isFinite(Number(r.valores[analitoId].valor)))
    .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0))
    .map((r) => {
      const v = r.valores[analitoId];
      const refMin = v.refMin !== undefined ? v.refMin : pad.refMin;
      const refMax = v.refMax !== undefined ? v.refMax : pad.refMax;
      return {
        data: r.data,
        valor: Number(v.valor),
        unidade: v.unidade || pad.unidade,
        refMin,
        refMax,
        status: avaliarStatusExame(v.valor, refMin, refMax),
      };
    });
  return { def, pontos };
}

/** Gera alertas práticos baseados em evidência quando os últimos exames estão fora da faixa. */
export function alertasExames(registros = [], sexo = 'M') {
  const u = ultimosValoresExames(registros, sexo);
  const alertas = [];
  const check = (id, cond, titulo, acao) => {
    const it = u[id];
    if (it && cond(it)) alertas.push({ id, nome: it.nome, valor: it.valor, unidade: it.unidade, data: it.data, status: it.status, titulo, acao });
  };
  check('ldl', (x) => x.status === 'alto', 'LDL acima da faixa', 'Reforçar fibra solúvel (aveia, psyllium, feijão, maçã) e reduzir gordura saturada para < 7–10% das kcal.');
  check('nao_hdl', (x) => x.status === 'alto', 'Não-HDL elevado', 'Priorizar fibras solúveis, azeite, castanhas e peixes gordos; cortar trans e ultraprocessados.');
  check('triglicerideos', (x) => x.status === 'alto', 'Triglicerídeos elevados', 'Reduzir açúcar adicionado, refinados e álcool; incluir ômega-3 (sardinha/salmão) e treino.');
  check('glicemia_jejum', (x) => x.status === 'alto', 'Glicemia de jejum alta', 'Aumentar fibra, evitar carboidrato refinado isolado, fazer jantar menor 2–3 h antes de dormir.');
  check('hba1c', (x) => x.status === 'alto', 'HbA1c elevada', 'Priorizar comida de verdade, fibra ≥ 30 g/dia, proteína adequada e atividade física regular.');
  check('tgp', (x) => x.status === 'alto', 'TGP elevada', 'Revisar álcool, excesso calórico e açúcar livre; priorizar vegetais e proteína magra.');
  check('tgo', (x) => x.status === 'alto', 'TGO elevada', 'Pode subir após treino intenso; repetir se persistir e acompanhar com médico.');
  check('ggt', (x) => x.status === 'alto', 'GGT elevada', 'Reduzir álcool e ultraprocessados; conversar com médico se persistir.');
  check('acido_urico', (x) => x.status === 'alto', 'Ácido úrico elevado', 'Reforçar hidratação, moderar embutidos/miúdos/frutose livre e álcool.');
  check('creatinina', (x) => x.status === 'alto', 'Creatinina acima da faixa', 'Garantir hidratação adequada e avaliar com médico (massa muscular e creatina também influenciam).');
  check('vitamina_d', (x) => x.status === 'baixo', 'Vitamina D baixa', 'Exposição solar segura, peixes gordos e avaliar suplementação com médico.');
  check('b12', (x) => x.status === 'baixo', 'Vitamina B12 baixa', 'Incluir ovos, peixes, carnes ou laticínios e avaliar reposição com médico.');
  check('ferritina', (x) => x.status === 'baixo', 'Ferritina baixa', 'Combinar fontes de ferro (carne, feijão, lentilha) com vitamina C; evitar café junto da refeição.');
  check('pcr_us', (x) => x.status === 'alto', 'PCR-us elevada', 'Avaliar com médico; na dieta, reforçar vegetais variados, ômega-3, fibra e reduzir ultraprocessados.');
  check('sodio', (x) => x.status === 'alto', 'Sódio sérico alto', 'Checar hidratação e reduzir sódio alimentar (< 2 g/dia OMS).');
  check('potassio', (x) => x.status === 'baixo', 'Potássio baixo', 'Incluir frutas/vegetais ricos em potássio (banana, abacate, batata, feijão) e revisar com médico.');
  return alertas;
}

/**
 * Gera análise completa do período para a sub-aba Saúde (0 tokens).
 * diarios: [{ data, refeicoes }], waters: [[data, { itens: [{ ml }] }]], metaFn(data) -> meta.
 */
export function analisarSaudePeriodo(
  diarios = [],
  waters = [],
  metaFn,
  { sexo = 'M', idade = 30, peso = 0, foods = [], exames = [], calorAgua = false, climaAgua = null, treinoHoje = false, eqMapa = null, base = null } = {},
) {
  const comItens = diarios.map((d) => ({ data: d.data, refeicoes: d.refeicoes || {}, itens: somaItensDia(d) })).filter((d) => d.itens.length > 0);
  const nDias = comItens.length;
  const aguaMeta = metaAguaEFSA({ sexo, pesoKg: peso, treino: treinoHoje, calor: calorAgua, clima: climaAgua });
  const exUltimos = ultimosValoresExames(exames, sexo);
  const exAlertas = alertasExames(exames, sexo);
  if (!nDias) {
    return {
      nDias: 0, qualidadeMedia: null, razaoKNa: null, fibraPor1000: 0, pctProtRef: null, aguaMediaMl: 0,
      aguaMetaMl: aguaMeta.metaBebidaMl, aguaMeta,
      gordSatMediaG: null, pctKcalGordSat: null, gordTransMediaG: null, coberturaGordSat: 0,
      novaPctKcal: null, novaContagem: { 1: 0, 2: 0, 3: 0, 4: 0 }, itensUltraprocessados: [], coberturaNova: 0,
      plantasUnicas: 0, plantasSemanaEst: 0, plantasLista: [],
      protPorKgDia: null, protMediaRef: null,
      examesUltimos: exUltimos, alertasExames: exAlertas, trocasLocais: [],
      micros: [], lacunas: [], topAlimentos: [], dicas: ['Registre suas refeições por alguns dias para liberar a análise nutricional.'],
    };
  }

  const foodById = new Map((Array.isArray(foods) ? foods : []).map((f) => [f.id, f]));
  let somaNota = 0, nNotas = 0, somaKcal = 0, somaFibra = 0, somaSodio = 0, somaProt = 0;
  let somaGordSat = 0, somaGordTrans = 0, kcalComSat = 0, kcalComTrans = 0;
  let kcalComNova = 0, kcalNova4 = 0, kcalNova4Ruins = 0, kcalNova4Bons = 0;
  const novaContagem = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const ultraSet = new Set();
  const ultraBonsSet = new Set();
  let refsPrincipais = 0, refsNaMetaProt = 0, somaProtRefs = 0;
  const freqMap = new Map();
  const todosItens = [];
  const alvoProtRef = peso > 0 ? peso * 0.3 : 24;
  const alvoProtRefIdeal = peso > 0 ? peso * 0.4 : 30;

  for (const d of comItens) {
    const tot = totaisBasicos(d.itens);
    const meta = typeof metaFn === 'function' ? metaFn(d.data) : (metaFn || { kcal: 2000, prot: 150, fibra: 28, sodio: 2000 });
    const q = qualidadeDia(tot, meta, d.itens, { sexo, idade });
    if (q) { somaNota += q.nota; nNotas += 1; }
    somaKcal += tot.kcal; somaFibra += tot.fibra; somaSodio += tot.sodio_mg; somaProt += tot.prot;
    todosItens.push(...d.itens);

    for (const [refId, lista] of Object.entries(d.refeicoes)) {
      if (!['cafe', 'almoco', 'jantar', 'lanche'].includes(refId)) continue;
      const validos = (lista || []).filter((i) => !i.planejado);
      if (!validos.length) continue;
      const pRef = validos.reduce((s, i) => s + (i.n?.prot || 0), 0);
      if (['cafe', 'almoco', 'jantar'].includes(refId)) {
        refsPrincipais += 1;
        somaProtRefs += pRef;
        if (pRef >= alvoProtRef) refsNaMetaProt += 1;
      }
    }

    for (const it of d.itens) {
      const f = it.foodId ? foodById.get(it.foodId) : null;
      const kItem = it.n?.kcal || 0;
      const gSat100 = it.por100?.gord_sat_g ?? f?.gord_sat_g ?? null;
      if (gSat100 != null && it.g > 0) {
        somaGordSat += (Number(gSat100) * it.g) / 100;
        kcalComSat += kItem;
      }
      const gTr100 = it.por100?.gord_trans_g ?? f?.gord_trans_g ?? null;
      if (gTr100 != null && it.g > 0) {
        somaGordTrans += (Number(gTr100) * it.g) / 100;
        kcalComTrans += kItem;
      }
      const novaG = novaDoItem(it, f) || 0;
      if (novaG >= 1 && novaG <= 4) {
        novaContagem[novaG] += 1;
        kcalComNova += kItem;
        if (novaG === 4) {
          kcalNova4 += kItem;
          const cl = classificarUltraprocessado(it, f);
          const nomeSimples = String(it.nome || '').split(',')[0].trim();
          if (cl?.nivel === 'bom') {
            kcalNova4Bons += kItem;
            ultraBonsSet.add(nomeSimples);
          } else {
            kcalNova4Ruins += kItem;
            ultraSet.add(nomeSimples);
          }
        }
      }
      const k = it.foodId || limparNome(it.nome);
      const cur = freqMap.get(k) || { id: it.foodId, nome: String(it.nome || '').split(',')[0].trim(), vezes: 0, kcal: 0 };
      cur.vezes += 1; cur.kcal += kItem;
      freqMap.set(k, cur);
    }
  }

  const baseRef = base || (foodById.size ? { porId: foodById } : null);
  const micDe = (it) => it.por100?.mic || (it.foodId && foodById.get(it.foodId)?.mic) || null;
  const micEstDe = (it) => it.por100?.micEstimado || (it.foodId && foodById.get(it.foodId)?.microsEstimados) || null;
  const eqRegDe = (it) => obterRegistroEquivalente(it, eqMapa, baseRef);
  const micEqDe = (it) => eqRegDe(it)?.micEq || null;
  const { tot: micTot, cobertura } = somarMicros(todosItens, micDe, micEstDe, micEqDe, eqRegDe);
  const micros = MICROS.filter((m) => refMicro(m, sexo, idade)).map((m) => {
    const ref = refMicro(m, sexo, idade);
    const media = micTot[m[0]] / nDias;
    const pct = ref > 0 ? Math.round((media / ref) * 100) : 0;
    return { campo: m[0], nome: m[1], un: m[2], media: Math.round(media * 100) / 100, ref, pct, status: pct < 75 ? 'baixo' : 'ok' };
  }).sort((a, b) => a.pct - b.pct);

  const lacunas = cobertura >= 0.3 ? micros.filter((m) => m.pct < 80).slice(0, 3) : [];
  const potMedio = (micTot.potassio_mg || 0) / nDias;
  const sodMedio = somaSodio / nDias;
  const kcalMedia = somaKcal / nDias;
  const protMedia = somaProt / nDias;
  const fibraMedia = somaFibra / nDias;
  const razaoKNa = sodMedio > 0 && cobertura > 0 ? Math.round((potMedio / sodMedio) * 100) / 100 : null;
  const fibraPor1000 = somaKcal > 0 ? Math.round(((somaFibra / somaKcal) * 1000) * 10) / 10 : 0;
  const pctProtRef = refsPrincipais > 0 ? Math.round((refsNaMetaProt / refsPrincipais) * 100) : null;
  const protMediaRef = refsPrincipais > 0 ? Math.round((somaProtRefs / refsPrincipais) * 10) / 10 : null;
  const protPorKgDia = peso > 0 ? Math.round((protMedia / peso) * 100) / 100 : null;

  const coberturaGordSat = somaKcal > 0 ? Math.round((kcalComSat / somaKcal) * 100) / 100 : 0;
  const gordSatMediaG = kcalComSat > 0 ? Math.round((somaGordSat / nDias) * 10) / 10 : null;
  const pctKcalGordSat = kcalComSat > 0 ? Math.round(((somaGordSat * 9) / kcalComSat) * 1000) / 10 : null;
  const gordTransMediaG = kcalComTrans > 0 ? Math.round((somaGordTrans / nDias) * 100) / 100 : null;
  const coberturaNova = somaKcal > 0 ? Math.round((kcalComNova / somaKcal) * 100) / 100 : 0;
  const novaPctKcal = kcalComNova > 0 ? Math.round((kcalNova4 / kcalComNova) * 1000) / 10 : null;
  const novaRuinsPctKcal = kcalComNova > 0 ? Math.round((kcalNova4Ruins / kcalComNova) * 1000) / 10 : null;
  const novaBonsPctKcal = kcalComNova > 0 ? Math.round((kcalNova4Bons / kcalComNova) * 1000) / 10 : null;

  const plantas = contarDiversidadePlantas(todosItens, foodById, nDias);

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

  const resultadoParcial = {
    fibraMedia: Math.round(fibraMedia * 10) / 10,
    sodioMedio: Math.round(sodMedio),
  };
  const trocasLocais = gerarTrocasLocais(resultadoParcial, todosItens, foodById);

  // Dicas críticas e diretas baseadas nos números reais do período
  const dicas = [];
  if (sodMedio > 2000) dicas.push(`Sódio médio em ${Math.round(sodMedio)} mg/dia — acima do limite de 2.000 mg/dia (OMS). Corte embutidos, queijos muito salgados e temperos prontos.`);
  if (pctKcalGordSat != null && pctKcalGordSat >= 10) dicas.push(`Gordura saturada em ${pctKcalGordSat.toLocaleString('pt-BR')}% das kcal com dado (meta < 10%). Troque cortes gordos/manteiga por azeite e peixes.`);
  if (gordTransMediaG != null && gordTransMediaG > 0.2) dicas.push(`Gordura trans detectada (~${gordTransMediaG.toLocaleString('pt-BR')} g/dia; alvo ≈ 0 g). Elimine o produto fonte.`);
  if (novaRuinsPctKcal != null && novaRuinsPctKcal >= 15) {
    dicas.push(`Ultraprocessados de baixa qualidade somaram ${novaRuinsPctKcal.toLocaleString('pt-BR')}% das kcal classificadas. Substitua por comida de verdade (NOVA 1).`);
  } else if (novaPctKcal != null && novaPctKcal >= 20 && novaBonsPctKcal > 0) {
    dicas.push(`NOVA 4 total em ${novaPctKcal.toLocaleString('pt-BR')}% das kcal, mas ${novaBonsPctKcal.toLocaleString('pt-BR')}% veio de itens de boa composição (proteicos/integrais sem ingredientes críticos).`);
  }
  if (fibraMedia < 25 || fibraPor1000 < 14) dicas.push(`Fibra em ${Math.round(fibraMedia)} g/dia (${fibraPor1000.toLocaleString('pt-BR')} g/1.000 kcal). Alvo: 25–38 g/dia com aveia, feijão, legumes e frutas com casca.`);
  if (plantas.plantasSemanaEst < 20) dicas.push(`Diversidade de plantas em ~${plantas.plantasSemanaEst}/semana (meta ~30). Acrescente vegetais coloridos, ervas, sementes e leguminosas diferentes.`);
  if (razaoKNa != null && razaoKNa < 1.5) dicas.push(`Razão potássio/sódio em ${razaoKNa.toLocaleString('pt-BR')} (ideal ≥ 1,5). Some banana, abacate, batata ou feijão e baixe o sal.`);
  if (pctProtRef != null && pctProtRef < 65) dicas.push(`Só ${pctProtRef}% das refeições principais atingiram 0,3 g/kg de proteína (~${Math.round(alvoProtRef)}–${Math.round(alvoProtRefIdeal)} g). Distribua melhor para síntese muscular.`);
  if (aguaMediaMl > 0 && aguaMediaMl < aguaMeta.metaBebidaMl * 0.85) dicas.push(`Água média em ${(aguaMediaMl / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} L/dia abaixo da meta EFSA de ${(aguaMeta.metaBebidaMl / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} L em líquidos.`);
  if (exAlertas.length) dicas.push(`Exames em atenção: ${exAlertas.slice(0, 3).map((e) => e.titulo).join('; ')}.`);
  if (cobertura >= 0.4 && lacunas.length) dicas.push(`Maiores lacunas de micronutrientes: ${lacunas.map((l) => `${l.nome} (${l.pct}%)`).join(', ')}.`);
  if (!dicas.length) dicas.push('Base sólida no período. Mantenha diversidade de plantas, fibra alta, sódio controlado e proteína distribuída.');

  return {
    nDias,
    cobertura,
    qualidadeMedia: nNotas > 0 ? Math.round(somaNota / nNotas) : null,
    kcalMedia: Math.round(kcalMedia),
    protMedia: Math.round(protMedia),
    protPorKgDia,
    protMediaRef,
    alvoProtRefMin: Math.round(alvoProtRef),
    alvoProtRefMax: Math.round(alvoProtRefIdeal),
    fibraMedia: Math.round(fibraMedia * 10) / 10,
    sodioMedio: Math.round(sodMedio),
    gordSatMediaG,
    pctKcalGordSat,
    coberturaGordSat,
    gordTransMediaG,
    novaPctKcal,
    novaRuinsPctKcal,
    novaBonsPctKcal,
    novaContagem,
    itensUltraprocessados: [...ultraSet].slice(0, 8),
    itensUltraprocessadosBons: [...ultraBonsSet].slice(0, 8),
    coberturaNova,
    ...plantas,
    razaoKNa,
    fibraPor1000,
    pctProtRef,
    aguaMediaMl,
    aguaMetaMl: aguaMeta.metaBebidaMl,
    aguaMeta,
    examesUltimos: exUltimos,
    alertasExames: exAlertas,
    trocasLocais,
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
const REGEX_PORTATIL_PLANTAO = /whey|iogurte|queijo|ovo|atum|sardinha|frango|sanduiche|pao|wrap|tapioca|castanha|amendoim|pasta|banana|maca|uva|barra|aveia|leite|skyr|cottage|ricota|peito de peru|biscoito|mix/i;
const ehPortatilPlantao = (nome = '') => REGEX_PORTATIL_PLANTAO.test(limparNome(nome));

export function sugerirRefeicoesDespensa(restante = {}, itensDespensa = [], foods = [], { n = 3, modoPlantao = false } = {}) {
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

  const ordenarPlantao = (lista, tieFn = () => 0) => [...lista].sort((a, b) => {
    if (modoPlantao) {
      const pa = ehPortatilPlantao(a.food.nome) ? 1 : 0;
      const pb = ehPortatilPlantao(b.food.nome) ? 1 : 0;
      if (pb !== pa) return pb - pa;
    }
    return tieFn(a, b);
  });
  const protFontes = ordenarPlantao(
    resolvidos.filter((r) => (r.food.prot || 0) >= 10),
    (a, b) => (b.food.prot / b.food.kcal) - (a.food.prot / a.food.kcal),
  );
  const carbFontes = ordenarPlantao(
    resolvidos.filter((r) => (r.food.carb || 0) >= 12 && (r.food.prot || 0) < 15),
  );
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
      portatil: modoPlantao && itens.some((x) => ehPortatilPlantao(x.food.nome)),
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

// ---------- Parser em lote de itens (Despensa e Compras) ----------

const MAPA_UNIDADES = {
  kg: 'kg', quilo: 'kg', quilos: 'kg', kilo: 'kg', kilos: 'kg',
  g: 'g', gr: 'g', grama: 'g', gramas: 'g',
  l: 'L', lt: 'L', lts: 'L', litro: 'L', litros: 'L',
  ml: 'mL',
  un: 'un', und: 'un', unid: 'un', unidade: 'un', unidades: 'un',
  pct: 'pct', pte: 'pct', pacote: 'pct', pacotes: 'pct',
  cx: 'cx', caixa: 'cx', caixas: 'cx',
  dz: 'dz', duzia: 'dz', 'dúzia': 'dz',
  lata: 'lata', latas: 'lata',
  pote: 'pote', potes: 'pote',
  garrafa: 'garrafa', garrafas: 'garrafa',
  frasco: 'frasco', frascos: 'frasco',
  maco: 'maço', 'maço': 'maço', macos: 'maço', 'maços': 'maço',
  bandeja: 'bandeja', bandejas: 'bandeja',
  saco: 'saco', sacos: 'saco',
  fatia: 'fatia', fatias: 'fatia',
};

const RX_UN = Object.keys(MAPA_UNIDADES).sort((a, b) => b.length - a.length).join('|');

export function normalizarUnidadeItem(un = '') {
  const k = String(un || '').trim().toLowerCase().replace(/\.$/, '');
  return MAPA_UNIDADES[k] || (k ? k.slice(0, 12) : 'un');
}

function capitalizarItem(s) {
  const limpo = String(s || '').replace(/\s+/g, ' ').trim();
  if (!limpo) return '';
  return limpo.charAt(0).toUpperCase() + limpo.slice(1);
}

/**
 * Separa texto de lista em trechos por quebra de linha, `;` ou `,` (sem quebrar vírgula decimal como "1,5 kg").
 */
export function parsearListaItensTexto(texto = '') {
  const bruto = String(texto || '').replace(/\r/g, '\n');
  // Divide por nova linha, ponto-e-vírgula ou vírgula que NÃO esteja entre dígitos (ex.: 1,5)
  const partes = bruto
    .split(/[\n;]+|(?<!\d),(?!\d)|(?<=\d),(?!\d)/)
    .flatMap((p) => p.split(/(?<!\d),(?=\d)/))
    .map((p) => p.replace(/^\s*(?:[-*•·]|\[\s?[xX]?\s?\]|\d+[.)])\s+/, '').trim())
    .filter(Boolean);

  const rxIni = new RegExp(`^(\\d+(?:[.,]\\d+)?)\\s*(?:x\\s+)?(${RX_UN})?\\b\\s*(?:de\\s+)?(.+)$`, 'i');
  const rxFim = new RegExp(`^(.+?)\\s+(\\d+(?:[.,]\\d+)?)\\s*(${RX_UN})?$`, 'i');
  const acum = new Map();

  for (const parte of partes) {
    let nome = parte;
    let quantidade = 1;
    let unidade = 'un';

    const mIni = parte.match(rxIni);
    if (mIni && mIni[3]?.trim()) {
      const q = Number(mIni[1].replace(',', '.'));
      if (Number.isFinite(q) && q > 0 && q <= 10000) {
        quantidade = Math.round(q * 100) / 100;
        unidade = mIni[2] ? normalizarUnidadeItem(mIni[2]) : 'un';
        nome = mIni[3].trim();
      }
    } else {
      const mFim = parte.match(rxFim);
      if (mFim && mFim[3] && mFim[1]?.trim()) {
        const q = Number(mFim[2].replace(',', '.'));
        if (Number.isFinite(q) && q > 0 && q <= 10000) {
          quantidade = Math.round(q * 100) / 100;
          unidade = normalizarUnidadeItem(mFim[3]);
          nome = mFim[1].trim();
        }
      }
    }

    nome = nome.replace(/\s*[-–—:]\s*$/, '').trim().slice(0, 60);
    if (!nome || /^[\d.,\s]+$/.test(nome)) continue;
    nome = capitalizarItem(nome);
    const chave = `${normalizar(nome)}|${unidade}`;
    if (acum.has(chave)) {
      acum.get(chave).quantidade = Math.round((acum.get(chave).quantidade + quantidade) * 100) / 100;
    } else {
      acum.set(chave, {
        nome,
        quantidade,
        unidade,
        categoria: inferirCategoriaDespensa(nome),
      });
    }
  }

  return [...acum.values()];
}

/**
 * Formata quantidade/unidade compacta para exibição (ex.: "2 kg", "6 un", "1,5 L").
 */
export function fmtQtdItem(quantidade, unidade = 'un') {
  const q = Number(quantidade);
  if (!(q > 0)) return '';
  const n = (Math.round(q * 100) / 100).toLocaleString('pt-BR');
  return `${n} ${unidade || 'un'}`.trim();
}

/**
 * Mescla um item novo na lista existente da despensa/compras sem duplicar.
 * Devolve `{ item, atualizado }` onde `atualizado === true` se já existia.
 */
export function mesclarRegistroDespensa(listaAtual = [], novo, { destino = 'despensa', criarId = () => `p-${Date.now()}` } = {}) {
  const nome = capitalizarItem(String(novo?.nome || '').slice(0, 60));
  const nk = normalizar(nome);
  const qtd = Number(novo?.quantidade) > 0 ? Math.round(Number(novo.quantidade) * 100) / 100 : 1;
  const un = normalizarUnidadeItem(novo?.unidade || 'un');
  const cat = CATEGORIAS_DESPENSA.includes(novo?.categoria) ? novo.categoria : inferirCategoriaDespensa(nome);
  const existente = (listaAtual || []).find((x) => x && normalizar(x.nome) === nk);
  if (existente) {
    const mesmoUn = !existente.unidade || normalizarUnidadeItem(existente.unidade) === un;
    const novaQtd = mesmoUn && Number(existente.quantidade) > 0
      ? Math.round((Number(existente.quantidade) + qtd) * 100) / 100
      : qtd;
    const novoStatus = destino === 'compras'
      ? (existente.status === 'acabou' ? 'acabou' : 'acabando')
      : 'tem';
    return {
      atualizado: true,
      item: {
        ...existente,
        categoria: existente.categoria || cat,
        status: novoStatus,
        quantidade: novaQtd,
        unidade: un,
      },
    };
  }
  return {
    atualizado: false,
    item: {
      id: criarId(),
      nome,
      foodId: null,
      categoria: cat,
      status: destino === 'compras' ? 'acabando' : 'tem',
      validade: '',
      quantidade: qtd,
      unidade: un,
    },
  };
}
