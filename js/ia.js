// ia.js — IA via API do Gemini (camada gratuita, chave do usuário): estimar prato por foto ou por texto e ler rótulo.
// A chave fica só no localStorage deste aparelho (não vai para o backup). Sem faturamento ativado
// no projeto do Google AI Studio, a API só usa a cota gratuita: passou do limite, ela recusa (429), não cobra.
// A IA só IDENTIFICA e PESA; quando há correspondência na TACO, os nutrientes vêm da tabela (ver views/foto-ia.js).
// Ordem dos motores: IA embutida do Chrome (Gemini Nano, offline, sem cota) → API do Gemini (com limite diário do app).

import { localDisponivel, promptLocal } from './ia-local.js';
import { restantesHoje, registrarUso, limiteDiario } from './ia-cota.js';
import { lerWorkerUrl, lerSessaoWorker, chamarGeminiPeloWorker } from './worker-cli.js';
import { uid } from './utils.js';

const CHAVE_LS = 'geminiChave', MODELO_LS = 'geminiModelo';
const PONTE_URL_LS = 'ponteIaUrl', PONTE_TOKEN_LS = 'ponteIaToken', PONTE_MODO_LS = 'ponteIaModo';
const PONTE_MOTOR_LS = 'ponteIaMotor', PONTE_MODELO_LS = 'ponteIaModelo';
// Ordem de tentativa: o primeiro que existir para a chave é lembrado (modelos mudam de nome com o tempo).
export const MODELOS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash', 'gemini-3-flash-preview'];
const PERFIL_MODELO_LS = 'geminiPerfilModelo';
export const lerPerfilModelo = () => (ls(PERFIL_MODELO_LS) === 'rapido' ? 'rapido' : 'equilibrado');
export const salvarPerfilModelo = (m) => ls(PERFIL_MODELO_LS, m === 'rapido' ? 'rapido' : 'equilibrado');
const URL_API = (m) => `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`;

const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k) || ''; if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { return ''; } };
export const lerChaves = () => {
  const bruto = ls(CHAVE_LS);
  const vistas = new Set();
  const out = [];
  for (const raw of String(bruto || '').split(/[,;\r\n]+/)) {
    const k = limparChave(raw);
    if (!k || !chaveValida(k) || vistas.has(k)) continue;
    vistas.add(k);
    out.push(k);
  }
  return out;
};
export const lerChave = () => lerChaves()[0] || '';
/** Limpa o que veio colado (espaços, quebras de linha, aspas). */
export const limparChave = (c) => String(c || '').replace(/[\s"'`]/g, '');
/** Checagem leve: chaves do Google podem ter letras, números, _ - e ponto (formato novo "AQ.…"). Quem valida de fato é a API. */
export const chaveValida = (c) => /^[\w.-]{20,}$/.test(limparChave(c));
export const salvarChave = (c) => {
  const txt = String(c || '').trim();
  if (!txt) return ls(CHAVE_LS, '');
  const lista = txt.split(/[,;\r\n]+/).map(limparChave).filter(Boolean);
  ls(CHAVE_LS, lista.join('\n'));
};

// ---------- Ponte Privada (PC via Tailscale — Antigravity / Claude Code) ----------
export const lerPonte = () => ({
  url: ls(PONTE_URL_LS).replace(/\/+$/, ''),
  token: ls(PONTE_TOKEN_LS),
  modo: ls(PONTE_MODO_LS) || 'auto',       // 'auto' | 'ponte' | 'gemini'
  motor: ls(PONTE_MOTOR_LS) || 'agy',      // 'agy' | 'claude' | 'auto'
  modelo: ls(PONTE_MODELO_LS) || 'rapido', // 'rapido' | 'equilibrado' | 'analitico'
});
export const salvarPonte = ({ url, token, modo, motor, modelo } = {}) => {
  if (url !== undefined) ls(PONTE_URL_LS, String(url || '').trim().replace(/\/+$/, ''));
  if (token !== undefined) ls(PONTE_TOKEN_LS, String(token || '').trim());
  if (modo !== undefined) ls(PONTE_MODO_LS, ['auto', 'ponte', 'gemini'].includes(modo) ? modo : 'auto');
  if (motor !== undefined) ls(PONTE_MOTOR_LS, ['agy', 'claude', 'auto'].includes(motor) ? motor : 'agy');
  if (modelo !== undefined) ls(PONTE_MODELO_LS, ['rapido', 'equilibrado', 'analitico'].includes(modelo) ? modelo : 'rapido');
  if (url !== undefined || token !== undefined) cachePonteHealth = { ts: 0, res: null };
};
let cachePonteHealth = { ts: 0, res: null };
export async function verificarPonteRapido({ forcar = false, timeoutMs = 2500 } = {}) {
  const { url, token } = lerPonte();
  if (!url) return { ok: false, motivo: 'nao_configurada' };
  if (!forcar && cachePonteHealth.res && Date.now() - cachePonteHealth.ts < 20000) {
    return cachePonteHealth.res;
  }
  const ctrl = new AbortController();
  const tm = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(`${url}/health`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: ctrl.signal,
    });
    const j = await r.json().catch(() => ({}));
    const res = r.ok && j.ok
      ? { ok: true, motores: j.motores || [], modelo: j.modelo || '', pausados: j.pausados || {}, contexto: j.contexto || null }
      : { ok: false, motivo: `http_${r.status}` };
    cachePonteHealth = { ts: Date.now(), res };
    return res;
  } catch {
    const res = { ok: false, motivo: 'offline' };
    cachePonteHealth = { ts: Date.now(), res };
    return res;
  } finally {
    clearTimeout(tm);
  }
}
export async function testarPonte() {
  const { url, token } = lerPonte();
  if (!url) throw new Error('Informe o endereço da Ponte Privada.');
  const ctrl = new AbortController();
  const tm = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(`${url}/health`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: ctrl.signal });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j?.erro || `Ponte respondeu HTTP ${r.status}`);
    cachePonteHealth = { ts: Date.now(), res: { ok: true, motores: j.motores || [], modelo: j.modelo || '', pausados: j.pausados || {}, contexto: j.contexto || null } };
    return j;
  } finally { clearTimeout(tm); }
}

/** Motor que a ponte aceita agora: com o Antigravity pausado no PC, o pedido vai para o Claude Code. */
export const motorPonteEfetivo = (motor, saude) => (saude?.pausados?.agy && motor !== 'claude' ? 'claude' : motor);

// ---------- Prompts e esquemas ----------

const REGRAS_ITENS = `Para cada alimento: "nome" curto em português; "nome_taco" no estilo da Tabela TACO
(ex.: "Arroz, tipo 1, cozido", "Feijão, carioca, cozido", "Frango, peito, sem pele, grelhado", "Ovo, de galinha, inteiro, frito",
"Pão, trigo, francês", "Café, infusão 10%", "Leite, de vaca, integral"); "gramas" (peso estimado da porção consumida, em g ou ml);
e kcal, prot, carb, gord, fibra (g) desse peso, de preferência pela TACO. Separe preparações compostas nos ingredientes principais
quando fizer sentido (ex.: "café com leite" = café + leite). Considere óleo/gordura de preparo quando aparente.`;

const PROMPT_FOTO = `Você é um nutricionista brasileiro. Nas fotos (até 3 ângulos da MESMA refeição) há um prato. Identifique cada alimento
visível (sem contar duas vezes o que aparece em mais de uma foto) e estime o peso pela proporção do prato, talheres e porções caseiras
brasileiras. ${REGRAS_ITENS}
Para cada item, "confianca": alta, media ou baixa (quanto a foto permite identificar e pesar).
Em "ocultos", liste ingredientes PROVÁVEIS que não aparecem bem na foto (óleo ou manteiga de preparo, molhos, açúcar no café/suco,
queijo ralado), cada um com "motivo" curto; não repita o que já está em "itens"; se não houver, deixe vazio.
Se não houver comida na foto, devolva itens vazio e explique em "observacao". Responda só o JSON.`;

const PROMPT_TEXTO = `Você é um nutricionista brasileiro. O usuário descreveu o que comeu. Separe cada alimento e estime o peso
pelas quantidades ditas ou, se não houver, por porções caseiras brasileiras usuais (ex.: 1 pão francês ≈ 50 g, 1 ovo ≈ 50 g,
1 xícara de café com leite ≈ 200 ml, 1 colher de sopa de arroz ≈ 25 g). ${REGRAS_ITENS}
Se o texto não descrever comida, devolva itens vazio e explique em "observacao". Responda só o JSON.`;

const PROMPT_ROTULO = `Leia a TABELA NUTRICIONAL do rótulo na foto (padrão brasileiro ANVISA). Devolva o nome do produto e a marca
(se visíveis), a porção em gramas (ou ml) e sua descrição caseira (ex.: "1 scoop", "2 fatias"), e os valores da coluna da PORÇÃO
(base: "porcao"). Só se a tabela não tiver coluna da porção, use a de 100 g (base: "100g"). Valor energético em kcal; sódio em mg.
Se um valor não aparecer, omita o campo. Não invente valores. Se não houver tabela nutricional legível, explique em "observacao".`;

const PROMPT_ROTULO_MULTI = `Você é um nutricionista brasileiro baseado em evidências. Analise TODAS as fotos enviadas deste mesmo produto industrializado (podem incluir: frente/nome do produto, tabela nutricional e lista de ingredientes, em qualquer ordem).
Responda APENAS um JSON válido com:
- "nome": nome do produto (sem repetir a marca, se visível).
- "marca": marca do produto (se visível).
- "porcao_g": porção da tabela nutricional em gramas (ou mL, só número).
- "porcao_desc": descrição caseira da porção (ex.: "2 fatias", "1 scoop", "1 unidade").
- "por_100g": SOMENTE valores REALMENTE IMPRESSOS na tabela nutricional, já por 100 g (se a tabela só mostrar porção, converta exatamente para 100 g usando porcao_g). Campos: kcal, prot, carb, gord, fibra, sodio_mg, acucares_adicionados_g, gord_trans_g, gord_sat_g. SE UM CAMPO NÃO ESTIVER IMPRESSO, OMITA-O — nunca invente nem estime nutrientes da tabela.
- "ingredientes": lista de strings na ordem exata impressa no rótulo. Se não houver foto dos ingredientes, devolva [].
- "aditivos": lista de objetos {"nome": "...", "codigo": "INS ..."} (ou código E...) dos aditivos encontrados na lista de ingredientes.
- "nova": {"grupo": 1|2|3|4, "qualidade": "bom"|"moderado"|"ruim", "motivo": "explicação curta e honesta"} segundo classificação NOVA. IMPORTANTE: quando grupo=4 (ultraprocessado), avalie criticamente com base na literatura científica (Fang et al. BMJ 2024; Chen/Cordova Lancet 2023):
  * "bom": tecnicamente NOVA 4 (ex.: whey protein, bebida láctea/iogurte proteico sem açúcar adicionado alto, pão 100% integral com alta fibra) MAS com matriz alimentar real, alta proteína ou fibra e SEM ingredientes críticos (sem embutido/nitritos, sem gordura trans/hidrogenada, sem açúcar adicionado alto, sem excesso de sódio, sem emulsificantes problemáticos como CMC/polissorbato 80/carragena);
  * "moderado": NOVA 4 intermediário (ex.: açúcar adicionado moderado, emulsificante em estudo ou baixa densidade nutricional sem risco extremo);
  * "ruim": ultraprocessado prejudicial (bebida açucarada, embutido/nitritos, gordura trans/hidrogenada, açúcar/xarope entre primeiros ingredientes, snack/biscoito refinado hiperpalatável, sódio elevado com baixa proteína/fibra).
  Seja 100% honesto pelos ingredientes reais: se um produto "proteico" tiver açúcar adicionado alto ou ingredientes ruins, marque "moderado" ou "ruim" e explique por quê.
- "alertas": lista de alertas baseados em evidência encontrados no produto ({"titulo", "nivel": "alto"|"moderado"|"info", "evidencia": "forte"|"moderada"|"fraca", "motivo"}):
  * carne processada / nitrito / nitrato (IARC grupo 1 — evidência forte);
  * gordura trans / parcialmente hidrogenada (risco cardiovascular — evidência forte);
  * açúcar adicionado / xaropes (ex.: xarope de milho, maltodextrina — evidência forte/moderada);
  * sódio alto (> 600 mg/100 g — evidência forte);
  * adoçantes e corantes (incluir ressalva clara de evidência fraca/limitada quando for o caso).
- "avaliacao": 1 parágrafo curto (2 a 4 frases), direto e honesto, avaliando o impacto desse alimento em saúde e longevidade.
- "micros_estimados": estimativa aproximada por 100 g APENAS de vitaminas e minerais AUSENTES na tabela, deduzida dos ingredientes e suas proporções prováveis (ordem decrescente). Use apenas: calcio_mg, ferro_mg, magnesio_mg, fosforo_mg, potassio_mg, zinco_mg, vita_ug, vitc_mg, tiamina_mg, riboflavina_mg, piridoxina_mg, niacina_mg, colest_mg. Se não houver ingredientes ou base suficiente, omita os campos.
- "observacao": nota curta sobre legibilidade ou fotos ausentes.`;

const PROMPT_CARDAPIO = `Você é um nutricionista brasileiro. Na foto há um CARDÁPIO (de restaurante ou de dieta) ou uma lista de pratos.
Liste cada prato/alimento que a pessoa provavelmente vai comer e estime o peso de UMA porção usual servida no Brasil.
Separe pratos compostos nos ingredientes principais (ex.: "PF de frango" = arroz + feijão + frango grelhado + salada). ${REGRAS_ITENS}
Se não houver cardápio legível, devolva itens vazio e explique em "observacao". Responda só o JSON.`;

const PROMPT_RECEITA = `Você é um nutricionista brasileiro. Na foto há uma RECEITA (lista de ingredientes com quantidades).
Liste cada ingrediente com a quantidade da receita convertida em gramas (ou ml), usando medidas caseiras brasileiras quando a
receita usar xícaras/colheres. Ignore água e sal. Em "observacao" informe quantas porções a receita rende, se estiver escrito. ${REGRAS_ITENS}
Se não houver receita legível, devolva itens vazio e explique em "observacao". Responda só o JSON.`;

// ---------- Princípios únicos para todas as IAs de saúde (Nutri, Chef, Compras, Saúde, Personal) ----------
export const PRINCIPIOS_SAUDE_IA = `PRINCÍPIOS FIXOS (baseados em evidência — siga em todas as respostas):
- Prioridade: saúde e longevidade primeiro; depois hipertrofia e massa muscular.
- Guia Alimentar e evidência científica atual sobre ultraprocessados (BMJ 2024 / Lancet 2023): priorize comida de verdade (NOVA 1) e corte ultraprocessados prejudiciais (bebidas açucaradas, embutidos/nitritos, gordura trans, snacks/doces refinados), mas distinga com honestidade produtos NOVA 4 de boa composição nutricional (ex.: whey puro, laticínios/iogurtes proteicos sem açúcar adicionado alto, pães 100% integrais) cujo risco epidemiológico é neutro ou favorável.
- Sódio: < 2 g/dia (2.000 mg/dia, OMS).
- Gordura saturada: < 10% das kcal; gordura trans: ≈ 0 g.
- Fibra: 25–38 g/dia (ou ≥ 14 g/1.000 kcal).
- Diversidade de plantas: ~30 tipos diferentes/semana (frutas, verduras, legumes, leguminosas, integrais, castanhas, sementes, ervas).
- Proteína: 1,6–2,2 g/kg/dia, distribuída em 0,3–0,4 g/kg por refeição.
- Crononutrição: refeições maiores mais cedo; jantar menor e 2–3 h antes de dormir.
- Saúde intestinal: fibra variada + alimentos fermentados (iogurte natural, kefir, chucrute, kimchi, missô).
- Hidratação (EFSA): 2,5 L/dia homens e 2,0 L/dia mulheres de água total (~20% dos alimentos), com ajuste por peso, treino e calor.
- Exames de laboratório: quando houver valores no dossiê, cruze com a alimentação (ex.: LDL alto → reforçar fibra solúvel e reduzir saturada; glicemia/HbA1c alta → fibra e jantar leve cedo).
- Postura: seja direto e crítico, sem moralismo e sem elogios vazios; sempre diga claramente O QUE trocar pelo quê.`;

export function montarPromptComPrincipios(instrucao) {
  return `${PRINCIPIOS_SAUDE_IA}\n\n${String(instrucao || '').trim()}`;
}

const PROMPT_COACH = montarPromptComPrincipios(`Você é um nutricionista esportivo brasileiro. Abaixo estão SÓ números agregados da semana de um
usuário de um app de dieta (médias diárias, metas, aderência, peso e etiquetas). Escreva em português do Brasil:
"observacoes": exatamente 3 observações curtas (até 25 palavras cada), baseadas nos números (cite-os), sem diagnóstico médico;
"acao": 1 ação prática e específica para a próxima semana (até 30 palavras).
Não invente dados que não estão abaixo. Se houver poucos dias registrados, diga isso em uma das observações.`);

const N = { type: 'NUMBER' }, S = { type: 'STRING' };
const ESQUEMA_ITENS = {
  type: 'OBJECT',
  properties: {
    itens: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
      nome: S, nome_taco: S, gramas: N, kcal: N, prot: N, carb: N, gord: N, fibra: N,
    }, required: ['nome', 'gramas', 'kcal', 'prot', 'carb', 'gord'] } },
    observacao: S,
  },
  required: ['itens'],
};
const ITEM_FOTO = { type: 'OBJECT', properties: {
  nome: S, nome_taco: S, gramas: N, kcal: N, prot: N, carb: N, gord: N, fibra: N,
  confianca: { type: 'STRING', enum: ['alta', 'media', 'baixa'] }, motivo: S,
}, required: ['nome', 'gramas', 'kcal', 'prot', 'carb', 'gord'] };
const ESQUEMA_FOTO = {
  type: 'OBJECT',
  properties: { itens: { type: 'ARRAY', items: ITEM_FOTO }, ocultos: { type: 'ARRAY', items: ITEM_FOTO }, observacao: S },
  required: ['itens'],
};
const ESQUEMA_COACH = {
  type: 'OBJECT',
  properties: { observacoes: { type: 'ARRAY', items: S }, acao: S },
  required: ['observacoes', 'acao'],
};
const ESQUEMA_ROTULO = {
  type: 'OBJECT',
  properties: { nome: S, marca: S, porcao_g: N, porcao_desc: S, base: { type: 'STRING', enum: ['100g', 'porcao'] },
    kcal: N, prot: N, carb: N, gord: N, fibra: N, sodio_mg: N, observacao: S },
};
const ESQUEMA_ROTULO_MULTI = {
  type: 'OBJECT',
  properties: {
    nome: S, marca: S, porcao_g: N, porcao_desc: S,
    base: { type: 'STRING', enum: ['100g', 'porcao'] },
    kcal: N, prot: N, carb: N, gord: N, fibra: N, sodio_mg: N,
    por_100g: {
      type: 'OBJECT',
      properties: {
        kcal: N, prot: N, carb: N, gord: N, fibra: N, sodio_mg: N,
        acucares_adicionados_g: N, gord_trans_g: N, gord_sat_g: N,
      },
    },
    ingredientes: { type: 'ARRAY', items: S },
    aditivos: {
      type: 'ARRAY',
      items: { type: 'OBJECT', properties: { nome: S, codigo: S }, required: ['nome'] },
    },
    nova: {
      type: 'OBJECT',
      properties: { grupo: N, qualidade: { type: 'STRING', enum: ['bom', 'moderado', 'ruim'] }, motivo: S },
      required: ['grupo', 'motivo'],
    },
    alertas: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          titulo: S,
          nivel: { type: 'STRING', enum: ['alto', 'moderado', 'info'] },
          evidencia: { type: 'STRING', enum: ['forte', 'moderada', 'fraca'] },
          motivo: S,
        },
        required: ['titulo', 'motivo'],
      },
    },
    avaliacao: S,
    micros_estimados: {
      type: 'OBJECT',
      properties: {
        calcio_mg: N, ferro_mg: N, magnesio_mg: N, fosforo_mg: N, potassio_mg: N, zinco_mg: N,
        vita_ug: N, vitc_mg: N, tiamina_mg: N, riboflavina_mg: N, piridoxina_mg: N, niacina_mg: N, colest_mg: N,
      },
    },
    observacao: S,
  },
};

// ---------- Puras (testáveis) ----------

const num = (v, max) => { const n = Number(v); return v !== null && v !== '' && Number.isFinite(n) && n >= 0 ? Math.min(n, max) : null; };

/** Valida e limpa a resposta do modelo: números finitos ≥ 0, limites de sanidade, nome obrigatório. */
export function normalizarEstimativa(obj) {
  const limpar = (lista, oculto) => (Array.isArray(lista) ? lista : []).map((i) => ({
    nome: String(i?.nome || '').trim().slice(0, 50),
    nomeTaco: String(i?.nome_taco || '').trim().slice(0, 80),
    g: num(i?.gramas, 5000),
    kcal: num(i?.kcal, 10000),
    prot: num(i?.prot, 1000) ?? 0,
    carb: num(i?.carb, 1000) ?? 0,
    gord: num(i?.gord, 1000) ?? 0,
    fibra: num(i?.fibra, 200),
    confianca: ['alta', 'media', 'baixa'].includes(i?.confianca) ? i.confianca : null,
    ...(oculto ? { oculto: true, motivo: String(i?.motivo || '').trim().slice(0, 80) } : {}),
  })).filter((i) => i.nome && i.kcal != null);
  const itens = limpar(obj?.itens, false);
  // ingredientes ocultos prováveis: entram como sugestões desmarcadas (sem repetir nomes já listados)
  const nomes = new Set(itens.map((i) => i.nome.toLowerCase()));
  const ocultos = limpar(obj?.ocultos, true).filter((i) => !nomes.has(i.nome.toLowerCase())).slice(0, 5);
  return { itens, ocultos, obs: String(obj?.observacao || '').trim().slice(0, 300) };
}

/**
 * Rótulo → alimento para pré-preencher "Meus alimentos" (valores por 100 g, como o formulário espera).
 * Se a tabela só tinha a porção, converte por 100 g. Devolve null se não há kcal nem porção utilizável.
 */
export function rotuloParaAlimento(o) {
  const porcaoG = num(o?.porcao_g, 5000);
  const porPorcao = o?.base === 'porcao';
  const fator = porPorcao ? (porcaoG ? 100 / porcaoG : null) : 1;
  if (fator == null) return null;
  const v = (k, max) => { const x = num(o?.[k], max); return x == null ? null : Math.round(x * fator * 100) / 100; };
  const kcal = v('kcal', 10000);
  if (kcal == null) return null;
  const nome = String(o?.nome || '').trim(), marca = String(o?.marca || '').trim();
  const food = {
    nome: (nome ? (marca && !nome.toLowerCase().includes(marca.toLowerCase()) ? `${nome} — ${marca}` : nome) : marca || 'Produto do rótulo').slice(0, 80),
    ...(marca ? { marca: marca.slice(0, 50) } : {}),
    fonte: 'rótulo (lido por IA)', origem: 'rotulo',
    kcal, prot: v('prot', 1000), carb: v('carb', 1000), gord: v('gord', 1000), fibra: v('fibra', 200), sodio_mg: v('sodio_mg', 100000),
    porcoes: porcaoG ? [{ nome: String(o?.porcao_desc || '').trim().slice(0, 30) || 'porção', g: porcaoG }] : [],
  };
  food.falta = ['kcal', 'prot', 'carb', 'gord', 'fibra', 'sodio_mg'].filter((k) => food[k] == null);
  return food;
}

// ---------- Rótulo completo (até 3 fotos): validação estrita e rascunho em kv ----------

export const CHAVE_RASCUNHO_ROTULO = 'rascunhoRotulo';

/** Limites fisiológicos por 100 g: valores fora dessa faixa são REJEITADOS (não truncados). */
export const LIMITES_ROTULO_100G = {
  kcal: 950, prot: 100, carb: 100, gord: 100, fibra: 100, sodio_mg: 40000,
  acucares_adicionados_g: 100, gord_trans_g: 100, gord_sat_g: 100,
};

export const LIMITES_MICROS_100G = {
  calcio_mg: 5000, ferro_mg: 100, magnesio_mg: 1500, fosforo_mg: 3000, potassio_mg: 6000, zinco_mg: 100,
  vita_ug: 10000, vitc_mg: 3000, tiamina_mg: 50, riboflavina_mg: 50, piridoxina_mg: 50, niacina_mg: 200, colest_mg: 2500,
};

/**
 * Lê número estritamente dentro de [0, max]. Devolve null se vazio/ausente,
 * e { absurdo: true } quando o valor existe mas é inválido ou impossível.
 */
function lerNumEstrito(v, max) {
  if (v === undefined || v === null || v === '') return { ok: true, valor: null };
  if (typeof v === 'boolean') return { ok: false, valor: null };
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) return { ok: false, valor: null };
  return { ok: true, valor: Math.round(n * 100) / 100 };
}

/** Completa alertas com checagens determinísticas baseadas em evidência sem duplicar o que a IA trouxe. */
function combinarAlertas({ alertasIA = [], sodio_mg = null, gord_trans_g = null, acucares_adicionados_g = null, ingredientes = [], aditivos = [] }) {
  const out = [];
  const vistos = new Set();
  const add = (a) => {
    const titulo = String(a?.titulo || '').trim().slice(0, 70);
    const motivo = String(a?.motivo || '').trim().slice(0, 260);
    if (!titulo || !motivo) return;
    const chave = titulo.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[^a-z0-9]+/g, ' ').trim();
    if (vistos.has(chave)) return;
    vistos.add(chave);
    out.push({
      titulo,
      nivel: ['alto', 'moderado', 'info'].includes(a?.nivel) ? a.nivel : 'moderado',
      evidencia: ['forte', 'moderada', 'fraca'].includes(a?.evidencia) ? a.evidencia : 'moderada',
      motivo,
    });
  };
  for (const a of Array.isArray(alertasIA) ? alertasIA : []) add(a);
  const textoIng = [...ingredientes, ...aditivos.map((a) => `${a.nome} ${a.codigo || ''}`)].join(' ').toLowerCase();
  const jaTem = (rx) => out.some((a) => rx.test(`${a.titulo} ${a.motivo}`.toLowerCase()));
  if (sodio_mg != null && sodio_mg > 600 && !jaTem(/s[oó]dio/)) {
    add({
      titulo: 'Sódio alto',
      nivel: 'alto',
      evidencia: 'forte',
      motivo: `${Math.round(sodio_mg)} mg de sódio por 100 g (acima de 600 mg/100 g, limiar da ANVISA/OMS).`,
    });
  }
  if (/nitrit|nitrat|ins\s*249|ins\s*250|ins\s*251|ins\s*252|e\s*249|e\s*250|e\s*251|e\s*252/.test(textoIng) && !jaTem(/nitrit|nitrat|iarc/)) {
    add({
      titulo: 'Nitrito / nitrato (carne processada)',
      nivel: 'alto',
      evidencia: 'forte',
      motivo: 'Associado a carnes processadas, classificadas pela IARC no grupo 1 (carcinogênico para humanos).',
    });
  }
  if ((gord_trans_g != null && gord_trans_g >= 0.2) || /hidrogenad|gordura trans/.test(textoIng)) {
    if (!jaTem(/trans|hidrogenad/)) {
      add({
        titulo: 'Gordura trans / hidrogenada',
        nivel: 'alto',
        evidencia: 'forte',
        motivo: 'Eleva LDL e risco cardiovascular; a OMS recomenda evitar ao máximo.',
      });
    }
  }
  if ((acucares_adicionados_g != null && acucares_adicionados_g >= 10) || /xarope de milho|xarope de glicose|xarope de frutose|maltodextrina|a[cç][uú]car invertido/.test(textoIng)) {
    if (!jaTem(/a[cç][uú]car|xarope|maltodextrina/)) {
      add({
        titulo: 'Açúcar adicionado / xaropes',
        nivel: 'moderado',
        evidencia: 'forte',
        motivo: 'Contém açúcares adicionados ou xaropes refinados; excesso piora controle glicêmico e calorias.',
      });
    }
  }
  if (/aspartame|sucralose|sacarina|ciclamato|acesulfame|stevia|est[eé]via|edulcorante|ado[cç]ante/.test(textoIng) && !jaTem(/ado[cç]ante|edulcorante|sucralose|aspartame/)) {
    add({
      titulo: 'Contém adoçantes',
      nivel: 'info',
      evidencia: 'fraca',
      motivo: 'Úteis para reduzir açúcar no curto prazo; há evidência fraca/mista sobre efeitos em uso crônico e microbiota.',
    });
  }
  if (/corante|tartrazina|vermelho 40|amarelo crep|caramelo iv|ins\s*1\d\d/.test(textoIng) && !jaTem(/corante|tartrazina/)) {
    add({
      titulo: 'Contém corantes',
      nivel: 'info',
      evidencia: 'fraca',
      motivo: 'Aditivo estético sem valor nutricional; evidência humana sobre dano direto ainda é fraca/limitada.',
    });
  }
  return out.slice(0, 10);
}

/**
 * Valida e normaliza a resposta JSON do fluxo "Ler rótulo" (até 3 fotos).
 * Rejeita números negativos/NaN/absurdos (registra os nomes em `descartados`) e mantém
 * `microsEstimados` estritamente separado dos dados impressos da tabela.
 */
export function normalizarRotuloMulti(entrada) {
  let o = entrada;
  if (typeof entrada === 'string') {
    o = jsonDoTexto(entrada);
    if (!o) return { food: null, ingredientes: [], aditivos: [], nova: null, alertas: [], avaliacao: '', microsEstimados: null, descartados: [], obs: 'Resposta da IA não estava em JSON legível.' };
  }
  if (!o || typeof o !== 'object') {
    return { food: null, ingredientes: [], aditivos: [], nova: null, alertas: [], avaliacao: '', microsEstimados: null, descartados: [], obs: 'Resposta vazia da IA.' };
  }

  const descartados = [];
  const porcaoCheck = lerNumEstrito(o.porcao_g, 5000);
  const porcaoG = porcaoCheck.ok && porcaoCheck.valor > 0 ? porcaoCheck.valor : null;
  if (!porcaoCheck.ok) descartados.push('porcao_g');
  const porcaoDesc = String(o.porcao_desc || '').trim().slice(0, 30);

  // Prioriza por_100g (se tiver ao menos 1 valor); senão, cai para o formato antigo (base: 'porcao' | '100g')
  const temPor100 = o.por_100g && typeof o.por_100g === 'object' && Object.values(o.por_100g).some((v) => v !== null && v !== undefined && v !== '');
  const fonteTabela = temPor100 ? o.por_100g : o;
  const converterPorcao = !temPor100 && o.base === 'porcao';
  const fator = converterPorcao ? (porcaoG ? 100 / porcaoG : null) : 1;

  const tabela = {};
  for (const [k, max] of Object.entries(LIMITES_ROTULO_100G)) {
    const bruto = fonteTabela[k];
    if (bruto === undefined || bruto === null || bruto === '') { tabela[k] = null; continue; }
    if (fator == null) { tabela[k] = null; descartados.push(k); continue; }
    const n = Number(bruto);
    if (typeof bruto === 'boolean' || !Number.isFinite(n) || n < 0) {
      tabela[k] = null;
      descartados.push(k);
      continue;
    }
    const val100 = Math.round(n * fator * 100) / 100;
    if (!Number.isFinite(val100) || val100 > max) {
      tabela[k] = null;
      descartados.push(k);
    } else {
      tabela[k] = val100;
    }
  }

  // Checagem de coerência energética (ex.: 4P + 4C + 9G muito acima de 100 g impossível já é pego acima;
  // aqui só descartamos soma macro absurda > 105 g/100 g? Melhor: não apagar tudo, só avisar quando P+C+G > 105).
  const somaMacro = (tabela.prot || 0) + (tabela.carb || 0) + (tabela.gord || 0);
  if (somaMacro > 108) {
    descartados.push('soma_macros');
  }

  // Ingredientes (lista limpa, sem duplicatas seguidas vazias)
  const ingRaw = Array.isArray(o.ingredientes)
    ? o.ingredientes
    : typeof o.ingredientes === 'string'
      ? o.ingredientes.split(/[,;\n]+/)
      : [];
  const ingredientes = ingRaw
    .map((x) => String(x || '').trim().replace(/^\.+|\.+$/g, '').slice(0, 80))
    .filter(Boolean)
    .slice(0, 80);

  // Aditivos
  const aditivos = (Array.isArray(o.aditivos) ? o.aditivos : [])
    .map((a) => {
      if (typeof a === 'string') return { nome: a.trim().slice(0, 60), codigo: '' };
      return {
        nome: String(a?.nome || '').trim().slice(0, 60),
        codigo: String(a?.codigo || '').trim().slice(0, 20),
      };
    })
    .filter((a) => a.nome)
    .slice(0, 30);

  // NOVA 1–4 (+ qualidade científica quando grupo = 4)
  const novaNum = Math.round(Number(o.nova?.grupo ?? o.nova));
  const qualIA = ['bom', 'moderado', 'ruim'].includes(o.nova?.qualidade) ? o.nova.qualidade : null;
  const nova = novaNum >= 1 && novaNum <= 4
    ? {
        grupo: novaNum,
        ...(novaNum === 4 && qualIA ? { qualidade: qualIA } : {}),
        motivo: String(o.nova?.motivo || '').trim().slice(0, 220),
      }
    : null;

  // Alertas
  const alertas = combinarAlertas({
    alertasIA: o.alertas,
    sodio_mg: tabela.sodio_mg,
    gord_trans_g: tabela.gord_trans_g,
    acucares_adicionados_g: tabela.acucares_adicionados_g,
    ingredientes,
    aditivos,
  });

  // Micronutrientes estimados (SEPARADO de `tabela` / `mic` impresso!)
  const microsEstimados = {};
  if (o.micros_estimados && typeof o.micros_estimados === 'object') {
    for (const [k, max] of Object.entries(LIMITES_MICROS_100G)) {
      const ck = lerNumEstrito(o.micros_estimados[k], max);
      if (!ck.ok) descartados.push(`micro_${k}`);
      else if (ck.valor != null && ck.valor > 0) microsEstimados[k] = ck.valor;
    }
  }
  const temMicrosEst = Object.keys(microsEstimados).length > 0;

  const nome = String(o.nome || '').trim().slice(0, 80);
  const marca = String(o.marca || '').trim().slice(0, 50);
  const avaliacao = String(o.avaliacao || '').trim().slice(0, 500);
  const obs = String(o.observacao || '').trim().slice(0, 300);

  const nomeFinal = (nome || marca || 'Produto do rótulo').slice(0, 80);
  const camposNut = ['kcal', 'prot', 'carb', 'gord', 'fibra', 'sodio_mg'];
  const food = {
    nome: nomeFinal,
    marca: marca || '',
    fonte: 'rotulo',
    origem: 'rotulo',
    kcal: tabela.kcal,
    prot: tabela.prot,
    carb: tabela.carb,
    gord: tabela.gord,
    fibra: tabela.fibra,
    sodio_mg: tabela.sodio_mg,
    porcoes: porcaoG ? [{ nome: porcaoDesc || 'porção', g: porcaoG }] : [],
    falta: camposNut.filter((k) => tabela[k] == null),
    ingredientes,
    aditivos,
    nova,
    alertas,
    avaliacao,
    microsEstimados: temMicrosEst ? microsEstimados : null,
  };
  if (tabela.acucares_adicionados_g != null) food.acucares_adicionados_g = tabela.acucares_adicionados_g;
  if (tabela.gord_trans_g != null) food.gord_trans_g = tabela.gord_trans_g;
  if (tabela.gord_sat_g != null) food.gord_sat_g = tabela.gord_sat_g;

  return { food, ingredientes, aditivos, nova, alertas, avaliacao, microsEstimados: temMicrosEst ? microsEstimados : null, descartados, obs };
}

const DATA_IMG_RE = /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
/** Aceita apenas data URLs raster em base64 (evita XSS por aspas ou SVG). */
export const limparDataUrlImagem = (v) => (typeof v === 'string' && DATA_IMG_RE.test(v) ? v : null);

/** Normaliza a estrutura do rascunho guardado em `kv/rascunhoRotulo`. */
export function normalizarRascunhoRotulo(raw) {
  const base = raw && typeof raw === 'object' ? raw : {};
  const fotosIn = base.fotos && typeof base.fotos === 'object' ? base.fotos : {};
  const limparFoto = limparDataUrlImagem;
  return {
    etapa: base.etapa === 'revisao' ? 'revisao' : 'captura',
    codigo: String(base.codigo || '').slice(0, 30),
    dica: String(base.dica || '').slice(0, 140),
    fotos: {
      frente: limparFoto(fotosIn.frente),
      tabela: limparFoto(fotosIn.tabela),
      ingredientes: limparFoto(fotosIn.ingredientes),
    },
    campos: base.campos && typeof base.campos === 'object' ? { ...base.campos } : null,
    resultado: base.resultado && typeof base.resultado === 'object' ? base.resultado : null,
    erro: String(base.erro || '').slice(0, 240),
    incluirMicrosEst: base.incluirMicrosEst !== false,
    apagadoEm: Number(base.apagadoEm) || 0,
    atualizadoEm: Number(base.atualizadoEm) || 0,
  };
}

/** Verdadeiro se houver alguma foto, campo ou resultado que valha oferecer "Continuar rótulo". */
export function rascunhoTemConteudo(raw) {
  const r = normalizarRascunhoRotulo(raw);
  if (r.fotos.frente || r.fotos.tabela || r.fotos.ingredientes) return true;
  if (r.resultado) return true;
  if (r.campos && Object.values(r.campos).some((v) => String(v ?? '').trim() !== '')) return true;
  return false;
}

export async function lerRascunhoRotulo(store) {
  const raw = await store.get('kv', CHAVE_RASCUNHO_ROTULO);
  if (!raw || !rascunhoTemConteudo(raw)) return null;
  return normalizarRascunhoRotulo(raw);
}

export async function salvarRascunhoRotulo(store, rascunho) {
  const limpo = { ...normalizarRascunhoRotulo(rascunho), apagadoEm: 0, atualizadoEm: Date.now() };
  if (!rascunhoTemConteudo(limpo)) {
    await limparRascunhoRotulo(store);
    return null;
  }
  await store.put('kv', CHAVE_RASCUNHO_ROTULO, limpo);
  return limpo;
}

export async function limparRascunhoRotulo(store) {
  const agora = Date.now();
  await store.put('kv', CHAVE_RASCUNHO_ROTULO, {
    etapa: 'captura',
    codigo: '',
    dica: '',
    fotos: { frente: null, tabela: null, ingredientes: null },
    campos: null,
    resultado: null,
    erro: '',
    incluirMicrosEst: true,
    apagadoEm: agora,
    atualizadoEm: agora,
  });
}

// ---------- Rascunhos persistentes e sincronizados de imagens da IA (1 chave por rascunho: `kv/rascMidia:<id>`) ----------

export const PREFIXO_RASCUNHO_MIDIA = 'rascMidia:';
export const chaveRascunhoMidia = (id) => `${PREFIXO_RASCUNHO_MIDIA}${String(id).slice(0, 80)}`;
export const MAX_RASCUNHOS_MIDIA = 6;
export const MAX_FOTOS_RASCUNHO_MIDIA = 3;
export const TIPOS_RASCUNHO_MIDIA = ['prato', 'cardapio', 'restaurante', 'exame', 'cupom', 'geladeira'];

/** Normaliza um único rascunho guardado em `kv/rascMidia:<id>`. */
export function normalizarRascunhoMidia(raw, fallbackId = '') {
  const base = raw && typeof raw === 'object' ? raw : {};
  const id = String(base.id || fallbackId || '').slice(0, 80);
  if (!id) return null;
  const tipo = TIPOS_RASCUNHO_MIDIA.includes(base.tipo) ? base.tipo : 'prato';
  const fotos = Array.isArray(base.fotos)
    ? base.fotos.map(limparDataUrlImagem).filter(Boolean).slice(0, MAX_FOTOS_RASCUNHO_MIDIA)
    : [];
  return {
    id,
    tipo,
    titulo: String(base.titulo || '').slice(0, 60),
    fotos,
    meta: base.meta && typeof base.meta === 'object' ? { ...base.meta } : {},
    erro: String(base.erro || '').slice(0, 240),
    apagadoEm: Number(base.apagadoEm) || 0,
    atualizadoEm: Number(base.atualizadoEm) || 0,
  };
}

/** Lista todos os rascunhos ativos (sem tombstones), ordenados do mais recente ao mais antigo. */
export async function lerRascunhosMidia(store) {
  const rows = typeof store.getAll === 'function' ? await store.getAll('kv') : [];
  const itens = [];
  for (const [k, v] of rows || []) {
    if (typeof k !== 'string' || !k.startsWith(PREFIXO_RASCUNHO_MIDIA)) continue;
    const norm = normalizarRascunhoMidia(v, k.slice(PREFIXO_RASCUNHO_MIDIA.length));
    if (!norm || norm.apagadoEm > 0 || !norm.fotos.length) continue;
    itens.push(norm);
  }
  itens.sort((a, b) => (b.atualizadoEm || 0) - (a.atualizadoEm || 0));
  return { itens };
}

export async function salvarRascunhoMidia(store, item) {
  if (!item || typeof item !== 'object') return null;
  const id = String(item.id || uid()).slice(0, 80);
  const chave = chaveRascunhoMidia(id);
  const rawEx = await store.get('kv', chave);
  const existente = rawEx ? normalizarRascunhoMidia(rawEx, id) : null;
  const fotosIn = Array.isArray(item.fotos) ? item.fotos : (existente?.fotos || []);
  const fotos = fotosIn.map(limparDataUrlImagem).filter(Boolean).slice(0, MAX_FOTOS_RASCUNHO_MIDIA);
  if (!fotos.length) {
    if (existente && !existente.apagadoEm) await removerRascunhoMidia(store, id);
    return null;
  }
  const agora = Date.now();
  const salvo = {
    id,
    tipo: TIPOS_RASCUNHO_MIDIA.includes(item.tipo) ? item.tipo : (existente?.tipo || 'prato'),
    titulo: String(item.titulo ?? existente?.titulo ?? '').slice(0, 60),
    fotos,
    meta: { ...(existente?.meta || {}), ...(item.meta && typeof item.meta === 'object' ? item.meta : {}) },
    erro: String(item.erro ?? '').slice(0, 240),
    apagadoEm: 0,
    atualizadoEm: agora,
  };
  await store.put('kv', chave, salvo);
  if (typeof store.getAll === 'function') {
    const { itens } = await lerRascunhosMidia(store);
    for (const exc of itens.slice(MAX_RASCUNHOS_MIDIA)) {
      await removerRascunhoMidia(store, exc.id);
    }
  }
  return salvo;
}

export async function removerRascunhoMidia(store, id) {
  if (!id) return;
  const sid = String(id).slice(0, 80);
  const agora = Date.now();
  await store.put('kv', chaveRascunhoMidia(sid), {
    id: sid,
    tipo: 'prato',
    titulo: '',
    fotos: [],
    meta: {},
    erro: '',
    apagadoEm: agora,
    atualizadoEm: agora,
  });
}

/** Mensagem clara em português para os erros da API. */
export function mensagemErro(status, msgApi = '', { viaWorker = false } = {}) {
  if (status === 429) return 'Cota gratuita do Gemini esgotada por agora (limite por minuto ou por dia). Tente mais tarde — nada é cobrado.';
  if (viaWorker && status === 401) return 'Sua sessão da IA expirou: entre de novo em Configurações › IA';
  if (status === 400 && /api key|API_KEY/i.test(msgApi)) return 'Chave do Gemini inválida. Confira em Configurações › IA.';
  if (status === 401 || status === 403) return 'Chave do Gemini sem permissão. Gere uma nova em aistudio.google.com/apikey.';
  if (status >= 500) return 'O Gemini está instável agora. Tente de novo em instantes.';
  return `Erro do Gemini (${status}). ${msgApi}`.trim();
}

// ---------- Chamada ----------

const blobBase64 = (b) => new Promise((ok, erro) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = erro; r.readAsDataURL(b); });

/** Motor disponível agora: 'ponte', 'local' (IA do Chrome), 'gemini' (chave cadastrada ou Worker conectado) ou null. */
export async function motorIA({ comImagem = false, preferirPrivada = false } = {}) {
  const ponte = lerPonte();
  if (ponte.url && ponte.modo !== 'gemini' && (preferirPrivada || ponte.modo === 'ponte')) return 'ponte';
  if (await localDisponivel(comImagem)) return 'local';
  const temWorker = !!(lerWorkerUrl() && lerSessaoWorker());
  if (temWorker) return 'gemini';
  if (ponte.url && ponte.modo === 'auto' && !lerChave()) return 'ponte';
  return lerChave() ? 'gemini' : null;
}

/** Texto curto sobre o motor e a cota, para mostrar nas telas de IA. */
export async function rotuloCota({ comImagem = false, preferirPrivada = false } = {}) {
  const m = await motorIA({ comImagem, preferirPrivada });
  if (m === 'ponte') return 'Ponte Privada (seu PC via Tailscale).';
  if (m === 'local') return 'IA do Chrome neste aparelho (offline, sem limite).';
  if (m === 'gemini') return `Gemini: ${restantesHoje()} de ${limiteDiario()} chamadas restantes hoje.`;
  return '';
}

/** Aviso quando a ponte respondeu com um motor diferente do pedido ('' = o mesmo). */
export const avisoTrocaMotor = (pedido, respondeu) => (pedido === 'agy' && respondeu === 'claude' ? 'O Antigravity não respondeu; quem analisou foi o Claude Code.' : '');

async function chamarPonte(partes, esquema, { tarefa = '', motor = 'agy', modelo = 'rapido', sinal = null } = {}) {
  const { url, token } = lerPonte();
  if (!url) throw new Error('Ponte Privada não configurada (Configurações › IA).');
  const payloadPartes = await Promise.all(partes.map(async (p) => (
    p.blob ? { tipo: 'imagem', mime: p.blob.type || 'image/jpeg', data: await blobBase64(p.blob) } : { tipo: 'texto', text: p.text }
  )));
  const ctrl = new AbortController();
  const tm = setTimeout(() => ctrl.abort(), 52000);
  // desistência na tela: abortar aqui faz a ponte encerrar o processo no PC
  const desistir = () => ctrl.abort();
  if (sinal?.aborted) desistir(); else sinal?.addEventListener('abort', desistir, { once: true });
  try {
    const r = await fetch(`${url}/ia`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ partes: payloadPartes, esquema, tarefa, motor, modelo }),
      signal: ctrl.signal,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j?.erro || `Erro na Ponte Privada (${r.status}).`);
    const troca = avisoTrocaMotor(motor, j.motor);
    if (troca) globalThis.dispatchEvent?.(new CustomEvent('ponte-motor', { detail: troca })); // o app.js mostra
    return j.dados;
  } catch (e) {
    if (e?.name === 'AbortError') throw new Error('A Ponte Privada demorou demais (52 s).');
    throw e;
  } finally { clearTimeout(tm); sinal?.removeEventListener('abort', desistir); }
}

/** Chamada genérica: Ponte Privada (Tailscale, se online) → IA do Chrome → Gemini (Cloudflare). */
async function chamar(partes, esquema, { preferirPrivada = false, permitirExterno = true, tarefa = '', motorForcado = null, ponteMotor = null, ponteModelo = null, sinal = null } = {}) {
  const ponte = lerPonte();
  const comImagem = partes.some((p) => p.blob);
  const tentarPonte = motorForcado !== 'gemini' && ponte.url && (motorForcado === 'ponte' || ponte.modo !== 'gemini');
  if (tentarPonte) {
    const hp = await verificarPonteRapido();
    if (hp.ok || ponte.modo === 'ponte' || motorForcado === 'ponte') {
      try {
        return await chamarPonte(partes, esquema, {
          tarefa,
          motor: motorPonteEfetivo(ponteMotor || ponte.motor || 'agy', hp),
          modelo: ponteModelo || ponte.modelo || 'rapido',
          sinal,
        });
      } catch (e) {
        if (sinal?.aborted || ponte.modo === 'ponte' || !permitirExterno) throw e;
        console.warn('Ponte Privada indisponível; usando servidor Gemini'); // sem o erro: pode citar o conteúdo enviado
      }
    }
  }
  if (!permitirExterno) throw new Error('Configure a Ponte Privada (Configurações › IA) ou autorize o envio ao Gemini.');
  if (motorForcado !== 'gemini' && await localDisponivel(comImagem)) {
    try { return await promptLocal(partes, esquema); } catch (e) { console.warn('IA do Chrome falhou; usando o Gemini', e); }
  }
  const rapido = optsRapido(tarefa);
  return chamarGemini(await Promise.all(partes.map(async (p) => (p.blob ? imagem(p.blob) : { text: p.text }))), esquema, { rapido });
}

const TAREFAS_RAPIDAS = new Set(['ler-rotulo', 'foto-prato', 'lista-cupom', 'ler-laudo']);
const optsRapido = (tarefa) => TAREFAS_RAPIDAS.has(String(tarefa || ''));
const STATUS_RETRY_MODELO = new Set([404, 429, 500, 502, 503, 504]);
const STATUS_RETRY_CHAVE = new Set([401, 403, 429, 500, 502, 503, 504]);
const STATUS_RETRY = STATUS_RETRY_MODELO;

/** Monta payload para o app Gemini/Claude (plano B manual sem limite de cota de API). */
export function promptExternoRotulo(dica = '') {
  return [
    'Analise as fotos deste rótulo de alimento (tabela nutricional, frente e ingredientes) e responda APENAS com um objeto JSON válido (sem texto antes ou depois), neste formato exato:',
    '{',
    '  "nome": "nome curto do produto",',
    '  "marca": "marca ou string vazia",',
    '  "porcao_desc": "ex.: 2 fatias",',
    '  "porcao_g": 50,',
    '  "base": "100g",',
    '  "kcal": 0,',
    '  "prot": 0,',
    '  "carb": 0,',
    '  "gord": 0,',
    '  "fibra": 0,',
    '  "sodio_mg": 0,',
    '  "acucares_adicionados_g": null,',
    '  "gord_sat_g": null,',
    '  "ingredientes": ["ingrediente 1", "ingrediente 2"],',
    '  "nova": 1',
    '}',
    'Regras: use ponto decimal, valores numéricos (null se ausente), e "nova" de 1 a 4 conforme a classificação NOVA (1=in natura, 2=ingrediente culinário, 3=processado, 4=ultraprocessado). Se os valores da tabela forem por porção e não por 100 g, defina "base": "porcao" e mantenha os valores da porção.',
    dica ? `Observação adicional: ${String(dica).trim()}` : '',
  ].filter(Boolean).join('\n');
}

/** Extrai objeto JSON de uma resposta colada do Gemini/Claude (prioriza bloco markdown ```json). */
export function parsearJsonExterno(texto = '') {
  const bruto = String(texto || '').trim();
  if (!bruto) throw new Error('Cole a resposta JSON do Gemini ou Claude primeiro.');
  const matchBloco = bruto.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidato = matchBloco ? matchBloco[1].trim() : bruto;
  const ini = candidato.indexOf('{');
  const fim = candidato.lastIndexOf('}');
  if (ini < 0 || fim <= ini) throw new Error('Não encontrei um JSON válido na resposta colada.');
  try {
    const obj = JSON.parse(candidato.slice(ini, fim + 1));
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      throw new Error('JSON inválido.');
    }
    if (obj.base == null && obj.por_100g === false) obj.base = 'porcao';
    if (obj.base == null && obj.por_100g === true) obj.base = '100g';
    if (obj.acucares_adicionados_g == null && obj.acucar_g != null) obj.acucares_adicionados_g = obj.acucar_g;
    return obj;
  } catch {
    throw new Error('O JSON colado está incompleto ou com erro de sintaxe.');
  }
}

/** API do Gemini: desativa thinking no 2.5, faz rodízio de chaves e fallback real entre modelos em 429/500/502/503/504/timeout (teto global 50 s). */
async function chamarGemini(partes, esquema, { rapido = false } = {}) {
  const usaWorker = !!(lerWorkerUrl() && lerSessaoWorker());
  const chaves = lerChaves();
  if (!usaWorker && !chaves.length) throw new Error('Entre na sua conta Google no topo do app para usar a IA do servidor (ou configure em Configurações › IA).');
  if (!navigator.onLine) throw new Error('Sem internet: a IA precisa de conexão.');
  if (restantesHoje() <= 0) throw new Error(`Limite diário do app atingido (${limiteDiario()} chamadas). Zera à meia-noite; dá para ajustar em Configurações › IA.`);
  const lembrado = ls(MODELO_LS);
  const usarRapido = rapido || lerPerfilModelo() === 'rapido';
  const baseOrdem = usarRapido
    ? ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-3-flash-preview']
    : MODELOS;
  const ordem = lembrado && baseOrdem.includes(lembrado) && !usarRapido
    ? [lembrado, ...baseOrdem.filter((m) => m !== lembrado)]
    : baseOrdem;
  const iniChave = chaves.length ? (Math.floor(Date.now() / 60000) % chaves.length) : 0;
  const prazoFinal = Date.now() + 50000;
  let ultimoErro = '';

  for (const modelo of ordem) {
    const restaMs = prazoFinal - Date.now();
    if (restaMs <= 1500) break;
    const timeoutTentativa = Math.min(20000, restaMs);
    const generationConfig = {
      responseMimeType: 'application/json',
      responseSchema: esquema,
      temperature: 0.2,
    };
    if (modelo.startsWith('gemini-2.5-')) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 };
    }
    const payloadObj = { contents: [{ parts: partes }], generationConfig };
    const corpo = JSON.stringify(payloadObj);
    let status = 0, j = {}, usouWorker = false;

    if (usaWorker) {
      try {
        const resp = await chamarGeminiPeloWorker(modelo, payloadObj, { timeoutMs: timeoutTentativa });
        if (!resp) throw new Error('Worker sem sessão.');
        status = resp.status; j = resp.json || {}; usouWorker = true;
      } catch (e) {
        ultimoErro = e?.message || 'Não foi possível falar com o Worker Cloudflare.';
        if (!chaves.length) continue;
        console.warn('Worker falhou; tentando chave local', e);
      }
    }

    if ((!status || STATUS_RETRY_CHAVE.has(status)) && chaves.length) {
      for (let i = 0; i < chaves.length; i++) {
        const rChave = prazoFinal - Date.now();
        if (rChave <= 1500) break;
        const chave = chaves[(iniChave + i) % chaves.length];
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), Math.min(18000, rChave));
        try {
          const r = await fetch(URL_API(modelo), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chave },
            body: corpo,
            signal: ctl.signal,
          });
          status = r.status;
          j = await r.json().catch(() => ({}));
          usouWorker = false;
        } catch (e) {
          ultimoErro = e?.name === 'AbortError' ? 'Tempo limite atingido ao consultar o Gemini.' : 'Não foi possível falar com o Gemini (rede).';
          status = 0;
          continue;
        } finally {
          clearTimeout(timer);
        }
        if (status >= 200 && status < 300) break;
        if (!STATUS_RETRY_CHAVE.has(status)) break;
        ultimoErro = mensagemErro(status, j?.error?.message, { viaWorker: false });
      }
    }

    if (status === 404 || status === 0 || STATUS_RETRY_MODELO.has(status)) {
      if (status && status !== 404) ultimoErro = mensagemErro(status, j?.error?.message, { viaWorker: usouWorker });
      continue;
    }
    if (status < 200 || status >= 300) throw new Error(mensagemErro(status, j?.error?.message, { viaWorker: usouWorker }));
    registrarUso();
    ls(MODELO_LS, modelo);
    const txt = j?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
    try { return JSON.parse(txt); } catch { throw new Error('O Gemini não devolveu uma resposta legível. Tente de novo.'); }
  }
  ls(MODELO_LS, null);
  throw new Error(ultimoErro || 'Nenhum modelo Gemini disponível agora. Tente de novo ou use o botão Gemini/Claude.');
}

const imagem = async (blob) => ({ inline_data: { mime_type: blob.type || 'image/jpeg', data: await blobBase64(blob) } });

/** Foto(s) do prato (1–3 ângulos, JPEG já comprimido) → { itens, ocultos, obs }. `dica` e `referencia` (escala) opcionais. */
export async function estimarFoto(blobs, dica = '', referencia = '') {
  const fotos = (Array.isArray(blobs) ? blobs : [blobs]).slice(0, 3).map((blob) => ({ blob }));
  const extra = (referencia ? `\nReferência de escala: ${referencia}. Use-a para estimar os pesos.` : '') + (dica ? `\nInformação do usuário sobre o prato: ${dica}` : '');
  const o = await chamar([...fotos, { text: PROMPT_FOTO + extra }], ESQUEMA_FOTO, { tarefa: 'foto-prato' });
  return normalizarEstimativa(o);
}

/** Texto livre ("2 ovos mexidos e 1 pão francês") → { itens, obs }. */
export async function estimarTexto(texto) {
  const o = await chamar([{ text: `${PROMPT_TEXTO}\n\nO que o usuário comeu: ${texto}` }], ESQUEMA_ITENS);
  return normalizarEstimativa(o);
}

/**
 * Foto(s) do rótulo (1–3: tabela, frente, ingredientes) → UMA única chamada de IA.
 * Aceita um Blob (compatibilidade), array de Blobs ou lista [{ tipo, blob }].
 */
export async function lerRotulo(entrada, { dica = '', motorForcado = null, ponteMotor = null, ponteModelo = null, sinal = null } = {}) {
  const bruto = Array.isArray(entrada) ? entrada : [entrada];
  const itens = bruto
    .map((x) => (x && x.blob ? { tipo: x.tipo || '', blob: x.blob } : { tipo: '', blob: x }))
    .filter((x) => x.blob)
    .slice(0, 3);
  const mapaRot = { tabela: 'tabela nutricional', frente: 'frente/nome do produto', ingredientes: 'lista de ingredientes' };
  const partes = [];
  const ordemTxt = [];
  itens.forEach((it, idx) => {
    partes.push({ blob: it.blob });
    if (mapaRot[it.tipo]) ordemTxt.push(`foto ${idx + 1}: ${mapaRot[it.tipo]}`);
  });
  const extra = (ordemTxt.length ? `\nOrdem das imagens: ${ordemTxt.join('; ')}.` : '')
    + (dica ? `\nDica do usuário: ${dica}` : '');
  partes.push({ text: PROMPT_ROTULO_MULTI + extra });
  const o = await chamar(partes, ESQUEMA_ROTULO_MULTI, { tarefa: 'ler-rotulo', motorForcado, ponteMotor, ponteModelo, sinal });
  return normalizarRotuloMulti(o);
}

// ---------- Personal Trainer IA & Nutricionista IA com memória integrada ----------
const ESQUEMA_ESPECIALISTA = {
  type: 'OBJECT',
  properties: {
    resposta: S,
    aprendizados: { type: 'ARRAY', items: S },
    novos_fatos: { type: 'ARRAY', items: S },
    treino_sugerido: {
      type: 'OBJECT',
      properties: {
        nome: S,
        objetivo_bloco: S,
        rotina_alvo_id: S,
        exercicios: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              id: S,
              series: N,
              reps_min: N,
              reps_max: N,
              descanso_s: N,
              motivo: S,
              execucao: S,
            },
            required: ['id', 'series'],
          },
        },
      },
    },
    ajuste_treino: {
      type: 'OBJECT',
      properties: {
        iniciar_deload: { type: 'BOOLEAN' },
        motivo: S,
        ajustar_metas_volume: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: { grupo: S, series_semana: N },
            required: ['grupo', 'series_semana'],
          },
        },
      },
    },
    plano_sugerido: {
      type: 'OBJECT',
      properties: {
        refeicoes: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              refeicao_id: S,
              titulo: S,
              justificativa: S,
              itens: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: { nome: S, gramas: N, kcal: N, prot: N, carb: N, gord: N, fibra: N },
                  required: ['nome', 'gramas', 'kcal'],
                },
              },
            },
            required: ['titulo', 'itens'],
          },
        },
        itens_comprar: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: { nome: S, motivo: S },
            required: ['nome'],
          },
        },
        meta_sugerida: {
          type: 'OBJECT',
          properties: { kcal: N, prot: N, carb: N, gord: N, motivo: S },
          required: ['kcal'],
        },
      },
    },
  },
  required: ['resposta'],
};

function promptEspecialista(papel) {
  const base = papel === 'personal'
    ? `Você é um Personal Trainer e fisiologista do exercício brasileiro de alto nível (referências: Brad Schoenfeld, Mike Israetel/RP, Eric Helms, Pedrosa/Maeo sobre hipertrofia em posição alongada).
Especialidade: construir um físico o mais estético, simétrico, coordenado e forte possível ao longo do tempo, com embasamento científico rigoroso e longevidade articular.
DIRETRIZES OBRIGATÓRIAS AO MONTAR OU AVALIAR TREINOS:
1. Estado real primeiro: leia fadigadosAgora, emRecuperacaoAgora, ultimos5Treinos, abaixoDoMinimo (MEV/MAV) e prioridadesMusculares. Não sobrecarregue músculos fadigados nem repita exercícios de feitosUltimas48h.
2. Máxima evidência de hipertrofia: priorize exercícios marcados (S) no catálogo — maior tensão mecânica em amplitude completa/posição alongada, excelente relação estímulo-fadiga (SFR) e sobrecarga progressiva previsível.
3. Coordenação motora e força de corpo inteiro: inclua compostos multiarticulares livres/integrados marcados (C) (agachamentos livres/unilaterais, terras/RDL, barras fixas, paralelas, desenvolvimentos livres, remadas livres, core integrado) para coordenação intermuscular, estabilidade e força funcional global.
4. Ordem técnica correta da sessão: organize dos exercícios mais exigentes neurologicamente e de corpo inteiro (C) → compostos multiarticulares secundários → isoladores de alta tensão/estética (deltoide lateral/posterior, braços, panturrilha, core).
5. Consistência com variação inteligente ao longo do tempo: MANTENHA os exercícios de consistenciaExercicios.emProgressaoManter por blocos de 4–8 semanas com foco em progressão real de carga/repetições (RIR 1–2); só varie quando um exercício aparecer em prontosParaVariar (platô ou ciclo longo >=6–8 semanas) ou houver desconforto articular, trocando por variação biomecânica complementar.
6. Execução técnica impecável: para cada exercício de treino_sugerido, preencha "execucao" (1–2 instruções objetivas de postura, amplitude máxima/alongamento, controle excêntrico e bracing) e "motivo" (por que entrou hoje: hipertrofia S, coordenação, progressão, prioridade ou variação).
7. Ações estruturadas: se o usuário pedir para revisar/ajustar uma rotina já existente de rotinasDetalhes, preencha "rotina_alvo_id" com o id exato dela em treino_sugerido para atualização em 1 toque. Se recomendar deload ou ajustar metas semanais por grupo (Peitoral, Costas, Ombros, Braços, Pernas, Core), preencha "ajuste_treino".`
    : `Você é um Nutricionista esportivo e clínico brasileiro baseado em evidências (referências: Helms, Morton, OMS, EFSA, Guia Alimentar Brasileiro, TACO/TBCA).
Especialidade: saúde e longevidade primeiro, recomposição corporal, micronutrientes, fibras, sódio/potássio, hidratação e hábitos sustentáveis.
DIRETRIZES DE AÇÕES PRÁTICAS (plano_sugerido):
- Quando sugerir refeições concretas (fechar o dia, plano para amanhã/plantão, pré/pós-treino), preencha "plano_sugerido.refeicoes" com itens quantificados em gramas e macros realistas (use refeicao_id compatível com dieta14d.hoje.refeicoesVazias/refeicoesPreenchidas quando souber) para o usuário lançar no diário em 1 toque.
- Quando sugerir alimentos para comprar (para cobrir lacunas, exames ou saúde), preencha "plano_sugerido.itens_comprar" (até 8 itens objetivos) para mandar à lista de compras em 1 toque.
- Quando o usuário pedir ajuste de meta calórica/macros (ou houver desalinhamento claro), preencha "plano_sugerido.meta_sugerida" com kcal, prot, carb, gord e motivo curto.`;
  return montarPromptComPrincipios(`${base}
Use os dados reais do dossiê integrado do usuário (treino + fadiga ao vivo + consistência + rotinas + avaliação corporal + dieta + hoje + saúde 7d + despensa + exames + memória de longo prazo).
Explique de forma clara, direta (colega) e científica o "porquê" fisiológico ou biomecânico (sem enrolação, sem elogios vazios, sem inventar dados).
Se o usuário perguntar sobre "perda de gordura localizada", seja honesto com a ciência (déficit energético global reduz gordura sistêmica; não há queima localizada relevante).
Devolva APENAS JSON válido no esquema pedido:
- "resposta": resposta prática e personalizada em português do Brasil (pode usar **negrito** e linhas iniciando com "- ").
- "aprendizados": 1 a 3 lições científicas curtas para o usuário aprender e fixar.
- "novos_fatos": 0 a 2 fatos duráveis novos que valem lembrar nas próximas conversas (ex.: dor no ombro direito, preferência por treinar 4x/semana, intolerância à lactose). Deixe vazio se não houver fato novo durável.
- "treino_sugerido" / "ajuste_treino": SOMENTE quando papel = personal e o usuário pedir montagem, revisão de rotina ou ajuste concreto; use APENAS IDs reais da lista compatível.
- "plano_sugerido": SOMENTE quando papel = nutricionista e houver sugestão concreta de refeições, compras ou ajuste de meta.`);
}

/** Conversa com Personal IA ou Nutricionista IA usando o dossiê longitudinal e histórico recente. */
export async function conversarEspecialista({ papel = 'personal', pergunta, dossie = {}, historico = [], idsCatalogo = [], catalogoResumo = [] } = {}) {
  const histTxt = (historico || []).slice(-6).map((m) => `${m.papel === 'usuario' ? 'Usuário' : 'Especialista'}: ${m.texto}`).join('\n');
  const listaCat = Array.isArray(catalogoResumo) && catalogoResumo.length ? catalogoResumo : idsCatalogo;
  const idsValidos = new Set(listaCat.map((x) => String(x || '').replace(/\(.*$/, '').trim()).filter(Boolean));
  const catTxt = papel === 'personal' && listaCat.length
    ? `\nExercícios compatíveis com os equipamentos do usuário — use SOMENTE o ID (antes dos parênteses) ao preencher treino_sugerido; (S)=máxima evidência hipertrofia, (C)=alta coordenação/corpo inteiro:\n${listaCat.slice(0, 220).join(', ')}`
    : '';
  const txt = `${promptEspecialista(papel)}

DOSSIÊ INTEGRADO DO USUÁRIO (JSON):
${JSON.stringify(dossie)}${catTxt}

HISTÓRICO RECENTE:
${histTxt || '(primeira mensagem)'}

PERGUNTA DO USUÁRIO:
${String(pergunta || '').trim()}`;
  const o = await chamar([{ text: txt }], ESQUEMA_ESPECIALISTA, { tarefa: `especialista-${papel}` });
  const treinoBruto = papel === 'personal' ? o?.treino_sugerido : null;
  const treinoSugerido = treinoBruto?.nome && Array.isArray(treinoBruto?.exercicios) && treinoBruto.exercicios.length
    ? {
        nome: String(treinoBruto.nome).trim().slice(0, 80),
        objetivoBloco: String(treinoBruto.objetivo_bloco || '').trim().slice(0, 220),
        rotinaAlvoId: String(treinoBruto.rotina_alvo_id || '').trim().slice(0, 80) || null,
        exercicios: treinoBruto.exercicios
          .map((e) => {
            const id = String(e?.id || '').replace(/\(.*$/, '').trim();
            const repsMin = Math.max(1, Math.min(30, Math.round(Number(e?.reps_min) || 8)));
            const repsMaxRaw = Math.max(1, Math.min(40, Math.round(Number(e?.reps_max) || 12)));
            const repsMax = Math.max(repsMin, repsMaxRaw);
            const descNum = e?.descanso_s === '' || e?.descanso_s == null ? NaN : Number(e.descanso_s);
            const descansoS = Number.isFinite(descNum) ? Math.max(0, Math.min(300, Math.round(descNum))) : 180;
            return {
              id,
              series: Math.max(1, Math.min(8, Math.round(Number(e?.series) || 3))),
              repsMin,
              repsMax,
              descansoS,
              motivo: String(e?.motivo || '').trim().slice(0, 160),
              execucao: String(e?.execucao || '').trim().slice(0, 260),
            };
          })
          .filter((e) => e.id && (!idsValidos.size || idsValidos.has(e.id))),
      }
    : null;

  const GRUPOS_VOL_OK = new Set(['Peitoral', 'Costas', 'Ombros', 'Braços', 'Pernas', 'Core']);
  const ajBruto = papel === 'personal' ? o?.ajuste_treino : null;
  const metasAj = Array.isArray(ajBruto?.ajustar_metas_volume)
    ? ajBruto.ajustar_metas_volume
        .map((x) => ({
          grupo: String(x?.grupo || '').trim(),
          seriesSemana: Math.max(4, Math.min(24, Math.round(Number(x?.series_semana) || 0))),
        }))
        .filter((x) => GRUPOS_VOL_OK.has(x.grupo) && x.seriesSemana >= 4)
        .slice(0, 6)
    : [];
  const ajusteTreino = ajBruto && (ajBruto.iniciar_deload === true || metasAj.length)
    ? {
        iniciarDeload: ajBruto.iniciar_deload === true,
        metasVolume: metasAj,
        motivo: String(ajBruto.motivo || '').trim().slice(0, 220),
      }
    : null;

  const plBruto = papel === 'nutricionista' ? o?.plano_sugerido : null;
  const refeicoesSug = Array.isArray(plBruto?.refeicoes)
    ? plBruto.refeicoes
        .map((r) => ({
          refeicaoId: String(r?.refeicao_id || '').trim().slice(0, 40),
          titulo: String(r?.titulo || '').trim().slice(0, 80),
          justificativa: String(r?.justificativa || '').trim().slice(0, 200),
          itens: (Array.isArray(r?.itens) ? r.itens : [])
            .map((it) => ({
              nome: String(it?.nome || '').trim().slice(0, 80),
              g: Math.max(1, Math.min(2000, Math.round(Number(it?.gramas) || 100))),
              kcal: Math.max(0, Math.min(3000, Math.round(Number(it?.kcal) || 0))),
              prot: Math.max(0, Math.min(300, Math.round((Number(it?.prot) || 0) * 10) / 10)),
              carb: Math.max(0, Math.min(500, Math.round((Number(it?.carb) || 0) * 10) / 10)),
              gord: Math.max(0, Math.min(200, Math.round((Number(it?.gord) || 0) * 10) / 10)),
              fibra: it?.fibra != null && Number.isFinite(Number(it.fibra)) ? Math.max(0, Math.min(80, Math.round(Number(it.fibra) * 10) / 10)) : null,
            }))
            .filter((it) => it.nome && it.kcal >= 0)
            .slice(0, 10),
        }))
        .filter((r) => r.titulo && r.itens.length)
        .slice(0, 3)
    : [];
  const comprasSug = Array.isArray(plBruto?.itens_comprar)
    ? plBruto.itens_comprar
        .map((x) => ({ nome: String(x?.nome || '').trim().slice(0, 60), motivo: String(x?.motivo || '').trim().slice(0, 140) }))
        .filter((x) => x.nome)
        .slice(0, 8)
    : [];
  const msBruto = plBruto?.meta_sugerida;
  const kcalMetaSug = Math.round(Number(msBruto?.kcal) || 0);
  const metaSugerida = msBruto && kcalMetaSug >= 1200 && kcalMetaSug <= 6000
    ? {
        kcal: kcalMetaSug,
        prot: Number(msBruto.prot) > 0 ? Math.min(400, Math.round(Number(msBruto.prot))) : null,
        carb: Number(msBruto.carb) >= 0 && msBruto.carb != null ? Math.min(900, Math.round(Number(msBruto.carb))) : null,
        gord: Number(msBruto.gord) > 0 ? Math.min(250, Math.round(Number(msBruto.gord))) : null,
        motivo: String(msBruto.motivo || '').trim().slice(0, 220),
      }
    : null;
  const planoSugerido = (refeicoesSug.length || comprasSug.length || metaSugerida)
    ? { refeicoes: refeicoesSug, itensComprar: comprasSug, metaSugerida }
    : null;

  return {
    resposta: String(o?.resposta || 'Não consegui gerar uma resposta agora. Tente reformular sua pergunta.').trim(),
    aprendizados: Array.isArray(o?.aprendizados) ? o.aprendizados.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 4) : [],
    novosFatos: Array.isArray(o?.novos_fatos) ? o.novos_fatos.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 3) : [],
    treinoSugerido: treinoSugerido && treinoSugerido.exercicios.length ? treinoSugerido : null,
    ajusteTreino,
    planoSugerido,
  };
}

/** Foto de cardápio (porção usual de cada prato) ou receita (quantidades da receita) → { itens, obs }. */
export async function estimarCardapio(blob, tipo = 'cardapio') {
  const o = await chamar([{ blob }, { text: tipo === 'receita' ? PROMPT_RECEITA : PROMPT_CARDAPIO }], ESQUEMA_ITENS);
  return normalizarEstimativa(o);
}

/** Coach semanal: números agregados (objeto) → { observacoes: [≤ 3], acao } ou null. */
export async function coachSemanal(numeros) {
  const o = await chamar([{ text: `${PROMPT_COACH}\n\nDados da semana (JSON):\n${JSON.stringify(numeros)}` }], ESQUEMA_COACH);
  return normalizarCoach(o);
}

/** Limpa a resposta do coach: até 3 observações não vazias e uma ação; null se inutilizável. */
export function normalizarCoach(o) {
  const obs = (Array.isArray(o?.observacoes) ? o.observacoes : []).map((t) => String(t || '').trim().slice(0, 300)).filter(Boolean).slice(0, 3);
  const acao = String(o?.acao || '').trim().slice(0, 300);
  return obs.length && acao ? { observacoes: obs, acao } : null;
}

// ---------- "Pergunte ao app": a IA só traduz a pergunta em consulta; a conta é feita no aparelho ----------
const ESQUEMA_CONSULTA = {
  type: 'OBJECT',
  properties: {
    nutriente: { type: 'STRING', enum: ['kcal', 'prot', 'carb', 'gord', 'fibra', 'sodio_mg'] },
    dias: N, fim: S, refeicao: S, agregacao: { type: 'STRING', enum: ['media', 'total', 'max', 'min'] },
  },
  required: ['nutriente', 'dias', 'agregacao'],
};

/** Pergunta em português → consulta (JSON). Só o texto da pergunta, as refeições e a data de hoje vão para a IA. */
export async function perguntaParaConsulta(pergunta, refs, hoje) {
  const txt = `Converta a pergunta de um usuário de app de dieta numa consulta JSON. Hoje é ${hoje}.
"nutriente": kcal, prot, carb, gord, fibra ou sodio_mg. "dias": quantos dias até "fim" (inclusive). "fim": AAAA-MM-DD (padrão: hoje).
"refeicao": um destes ids ou vazio: ${refs.map((r) => `${r.id} (${r.nome})`).join(', ')}. "agregacao": media (por dia), total, max ou min.
Pergunta: ${pergunta}`;
  return chamar([{ text: txt }], ESQUEMA_CONSULTA);
}

// ---------- Restaurante: pratos INTEIROS do cardápio (para escolher o melhor para o que falta no dia) ----------
const PROMPT_RESTAURANTE = `Você é um nutricionista brasileiro. Na foto há um CARDÁPIO de restaurante. Liste cada PRATO como um item só
(não separe em ingredientes), com o nome do cardápio em "nome", o peso de UMA porção usual servida no Brasil em "gramas" e kcal, prot,
carb, gord e fibra dessa porção (estimativa, de preferência por valores da TACO). Ignore bebidas alcoólicas e sobremesas só se não houver
pratos principais. Se não houver cardápio legível, devolva itens vazio e explique em "observacao". Responda só o JSON.`;

/** Foto de cardápio → pratos inteiros com a estimativa por porção ({ itens, obs }). */
export async function estimarRestaurante(blob) {
  const o = await chamar([{ blob }, { text: PROMPT_RESTAURANTE }], ESQUEMA_ITENS);
  return normalizarEstimativa(o);
}

// ---------- Receita por link (só Gemini: a ferramenta url_context lê a página) ----------
/** Extrai o 1º objeto JSON de um texto (a ferramenta de URL não aceita esquema de resposta). */
export function jsonDoTexto(txt) {
  const i = String(txt || '').indexOf('{'), j = String(txt || '').lastIndexOf('}');
  if (i < 0 || j <= i) return null;
  try { return JSON.parse(txt.slice(i, j + 1)); } catch { return null; }
}

/** Link de receita → { nome, porcoes, itens (como normalizarEstimativa), obs }. Sem chave nem Worker: erro pedindo para colar o texto. */
export async function lerReceitaLink(url) {
  const usaWorker = !!(lerWorkerUrl() && lerSessaoWorker());
  const chave = lerChave();
  if (!usaWorker && !chave) throw new Error('Para ler um link é preciso conectar a IA ou cadastrar a chave do Gemini (Configurações › IA). Sem ela, cole o texto da receita.');
  if (!navigator.onLine) throw new Error('Sem internet: cole o texto da receita.');
  if (restantesHoje() <= 0) throw new Error(`Limite diário do app atingido (${limiteDiario()} chamadas).`);
  const pedido = `${PROMPT_RECEITA.replace('Na foto há uma RECEITA', 'Na página do link há uma RECEITA')}
Responda SÓ um JSON: {"nome": "...", "porcoes": número, "itens": [{"nome","nome_taco","gramas","kcal","prot","carb","gord"}], "observacao": "..."}.
Link: ${url}`;
  const payloadObj = { contents: [{ parts: [{ text: pedido }] }], tools: [{ url_context: {} }], generationConfig: { temperature: 0.2 } };
  const corpo = JSON.stringify(payloadObj);
  for (const modelo of MODELOS) {
    let status = 0, j = {}, usouWorker = false;
    if (usaWorker) {
      try {
        const resp = await chamarGeminiPeloWorker(modelo, payloadObj);
        if (resp) { status = resp.status; j = resp.json || {}; usouWorker = true; }
      } catch (e) {
        if (!chave) throw new Error(e?.message || 'Não foi possível falar com o Worker Cloudflare.');
      }
    }
    if (!status && chave) {
      let r;
      try { r = await fetch(URL_API(modelo), { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chave }, body: corpo }); }
      catch { throw new Error('Não foi possível falar com o Gemini (rede).'); }
      status = r.status;
      j = await r.json().catch(() => ({}));
      usouWorker = false;
    }
    if (status === 404 || status === 400) continue;            // modelo sem a ferramenta de URL: tenta o próximo
    if (status < 200 || status >= 300) throw new Error(mensagemErro(status, j?.error?.message, { viaWorker: usouWorker }));
    registrarUso();
    const o = jsonDoTexto(j?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join(''));
    if (!o) throw new Error('Não consegui ler a receita desse link. Cole o texto da receita.');
    const n = normalizarEstimativa(o);
    const porcoes = Math.round(Number(o.porcoes));
    return { nome: String(o.nome || '').trim().slice(0, 80), porcoes: porcoes > 0 && porcoes <= 100 ? porcoes : null, ...n };
  }
  throw new Error('Nenhum modelo do Gemini leu o link. Cole o texto da receita.');
}

// ---------- Onda 3 & 4: Despensa por foto, Chef IA, Nutricionista IA e Avaliação Muscular ----------

const ESQUEMA_DESPENSA = {
  type: 'OBJECT',
  properties: {
    itens: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
      nome: S,
      categoria: { type: 'STRING', enum: ['Proteínas', 'Carboidratos', 'Hortifrúti', 'Laticínios', 'Gorduras e temperos', 'Outros'] },
      status: { type: 'STRING', enum: ['tem', 'acabando'] },
    }, required: ['nome', 'categoria'] } },
    observacao: S,
  },
  required: ['itens'],
};

const ESQUEMA_CHEF = {
  type: 'OBJECT',
  properties: {
    sugestoes: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
      titulo: S,
      preparo: S,
      justificativa: S,
      so_despensa: { type: 'BOOLEAN' },
      itens: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
        nome: S, nome_taco: S, gramas: N, kcal: N, prot: N, carb: N, gord: N, fibra: N,
      }, required: ['nome', 'gramas', 'kcal', 'prot', 'carb', 'gord'] } },
    }, required: ['titulo', 'itens', 'preparo'] } },
  },
  required: ['sugestoes'],
};

const ESQUEMA_NUTRI = {
  type: 'OBJECT',
  properties: {
    pontosFortes: { type: 'ARRAY', items: S },
    ajustes: { type: 'ARRAY', items: S },
    incluir: { type: 'ARRAY', items: S },
    trocas: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { tirar: S, colocar: S, motivo: S },
        required: ['tirar', 'colocar', 'motivo'],
      },
    },
    resumo: S,
  },
  required: ['pontosFortes', 'ajustes', 'incluir', 'resumo'],
};

const ESQUEMA_COMPRAS = {
  type: 'OBJECT',
  properties: {
    resumo: S,
    manter: { type: 'ARRAY', items: { type: 'OBJECT', properties: { nome: S, motivo: S }, required: ['nome', 'motivo'] } },
    trocar: { type: 'ARRAY', items: { type: 'OBJECT', properties: { item: S, por: S, motivo: S }, required: ['item', 'por', 'motivo'] } },
    evitar: { type: 'ARRAY', items: { type: 'OBJECT', properties: { nome: S, motivo: S }, required: ['nome', 'motivo'] } },
    comprar: { type: 'ARRAY', items: { type: 'OBJECT', properties: { nome: S, motivo: S }, required: ['nome', 'motivo'] } },
  },
  required: ['resumo', 'manter', 'trocar', 'evitar', 'comprar'],
};

const ESQUEMA_LAUDO = {
  type: 'OBJECT',
  properties: {
    data: S,
    obs: S,
    valores: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          id: S,
          valor: N,
          unidade: S,
          ref_min: N,
          ref_max: N,
        },
        required: ['id', 'valor'],
      },
    },
  },
  required: ['valores'],
};

const ESQUEMA_AVALIACAO = {
  type: 'OBJECT',
  properties: {
    resumo: S,
    pontosFortes: { type: 'ARRAY', items: S },
    simetria: S,
    prioridadesMusculares: { type: 'ARRAY', items: S },
    recomendacaoFase: S,
  },
  required: ['resumo', 'pontosFortes', 'prioridadesMusculares', 'recomendacaoFase'],
};

export async function escanearDespensaFoto(blobs) {
  const fotos = (Array.isArray(blobs) ? blobs : [blobs]).slice(0, 3).map((blob) => ({ blob }));
  const txt = `Liste os alimentos visíveis nesta geladeira/despensa/compra em português do Brasil.
Use nomes simples (ex.: "Ovos", "Peito de frango", "Banana", "Aveia", "Brócolis", "Iogurte natural").
Classifique em uma das categorias: Proteínas, Carboidratos, Hortifrúti, Laticínios, Gorduras e temperos, Outros.
Se parecer no fim do pacote/recipiente, marque status "acabando"; senão "tem". Responda só o JSON.`;
  const o = await chamar([...fotos, { text: txt }], ESQUEMA_DESPENSA, { tarefa: 'despensa' });
  const itens = (Array.isArray(o?.itens) ? o.itens : []).map((i) => ({
    nome: String(i?.nome || '').trim().slice(0, 60),
    categoria: ['Proteínas', 'Carboidratos', 'Hortifrúti', 'Laticínios', 'Gorduras e temperos', 'Outros'].includes(i?.categoria) ? i.categoria : 'Outros',
    status: i?.status === 'acabando' ? 'acabando' : 'tem',
  })).filter((i) => i.nome);
  return { itens, obs: String(o?.observacao || '').trim().slice(0, 240) };
}

const ESQUEMA_CUPOM = {
  type: 'OBJECT',
  properties: {
    itens: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          nome: S,
          quantidade: N,
          unidade: S,
        },
        required: ['nome'],
      },
    },
    observacao: S,
  },
  required: ['itens'],
};

const MAPA_UN_CUPOM = {
  kg: 'kg', k: 'kg', quilo: 'kg', quilos: 'kg',
  g: 'g', gr: 'g', grs: 'g', grama: 'g', gramas: 'g',
  l: 'L', lt: 'L', lts: 'L', litro: 'L', litros: 'L',
  ml: 'mL',
  un: 'un', und: 'un', unid: 'un', unidade: 'un', unidades: 'un',
  pct: 'pct', pte: 'pct', pacote: 'pct', pacotes: 'pct',
  cx: 'cx', caixa: 'cx', caixas: 'cx',
  dz: 'dz', duzia: 'dz', 'dúzia': 'dz',
  lata: 'lata', latas: 'lata',
  pote: 'pote', potes: 'pote',
  garrafa: 'garrafa', garrafas: 'garrafa',
  bdj: 'bandeja', bandeja: 'bandeja', bandejas: 'bandeja',
  maco: 'maço', 'maço': 'maço',
};

/**
 * Normaliza e limpa o retorno da IA de foto de lista à mão ou cupom/nota fiscal de mercado.
 * Remove códigos, preços (R$), excesso de pontuação, padroniza unidades e soma itens repetidos.
 */
export function normalizarItensCupom(obj) {
  const lista = Array.isArray(obj?.itens) ? obj.itens : [];
  const acum = new Map();
  for (const raw of lista) {
    let nome = String(raw?.nome || '')
      .replace(/R\$\s*\d+(?:[.,]\d{1,2})?/gi, ' ')
      .replace(/\b\d{6,14}\b/g, ' ')           // códigos de barras / internos
      .replace(/\b\d{1,3}[.,]\d{2}\s*$/g, ' ') // preço sobrando no fim
      .replace(/^\s*\d{1,4}\s*[-–.)]\s*/, ' ') // numeração da linha do cupom
      .replace(/\s+/g, ' ')
      .trim();
    if (!nome || /^(total|subtotal|troco|desconto|icms|cnpj|cpf|sacola|taxa|imposto|dinheiro|credito|debito|pix)$/i.test(nome)) continue;
    nome = nome.charAt(0).toUpperCase() + nome.slice(1);
    nome = nome.slice(0, 60);
    const qRaw = Number(String(raw?.quantidade ?? '').replace(',', '.'));
    const quantidade = Number.isFinite(qRaw) && qRaw > 0 && qRaw <= 10000 ? Math.round(qRaw * 100) / 100 : 1;
    const unRaw = String(raw?.unidade || '').trim().toLowerCase().replace(/\.$/, '');
    const unidade = MAPA_UN_CUPOM[unRaw] || (unRaw && unRaw.length <= 10 ? unRaw : 'un');
    const chave = `${nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()}|${unidade}`;
    if (acum.has(chave)) {
      acum.get(chave).quantidade = Math.round((acum.get(chave).quantidade + quantidade) * 100) / 100;
    } else {
      acum.set(chave, { nome, quantidade, unidade });
    }
  }
  return {
    itens: [...acum.values()],
    obs: String(obj?.observacao || '').trim().slice(0, 240),
  };
}

/**
 * Lê foto(s) de lista de mercado escrita à mão ou cupom/nota fiscal (NFC-e/SAT)
 * e devolve { itens: [{ nome, quantidade, unidade }], obs }, limpando códigos, preços e abreviações.
 */
export async function escanearListaOuCupomFoto(blobs) {
  const fotos = (Array.isArray(blobs) ? blobs : [blobs]).slice(0, 3).map((blob) => ({ blob }));
  const txt = `Leia esta imagem de uma LISTA DE MERCADO (escrita à mão ou digitada) ou de uma NOTA FISCAL / CUPOM DE MERCADO (NFC-e/SAT) brasileira.
Extraia apenas os alimentos e bebidas comprados ou listados.
REGRAS:
- Limpe códigos de barras, códigos internos, preços (R$), impostos, subtotais, CNPJ, formas de pagamento e itens não alimentícios (ex.: sacola, detergente).
- Expanda abreviações típicas de cupom fiscal para português claro (ex.: "LTE INT PIRAC 1L" -> nome: "Leite integral 1 L", quantidade: 1, unidade: "L"; "PTO FRGO RESF" -> nome: "Peito de frango", unidade: "kg").
- Quando houver peso/volume claro no cupom (ex.: 1,250 KG ou 2 UN), preencha "quantidade" e "unidade" (use: un, kg, g, L, mL, pct, cx, dz, lata, pote, garrafa, maço, bandeja).
- Se não houver itens legíveis, devolva itens vazio e explique em "observacao". Responda só o JSON.`;
  const o = await chamar([...fotos, { text: txt }], ESQUEMA_CUPOM, { tarefa: 'lista-cupom' });
  return normalizarItensCupom(o);
}

export function montarPromptChef({ restante, metaRefeicao = null, distribuicao = null, despensa = [], lacunasMicros = [], refeicao = 'próxima refeição', exames = null } = {}) {
  const emCasa = (despensa || []).filter((i) => i.status === 'tem').map((i) => i.nome).slice(0, 40);
  const alvo = metaRefeicao || restante || { kcal: 500, prot: 35, carb: 55, gord: 15 };
  const distTxt = distribuicao ? Object.entries(distribuicao).map(([k, v]) => `${k} ${Math.round(v * 100)}%`).join(', ') : '';
  return montarPromptComPrincipios(`Você é um nutricionista e chef prático brasileiro.
Monte 3 opções de receita/refeição concretas para a PRÓXIMA refeição: "${refeicao}".
REGRA DE DESPENSA: use APENAS os itens disponíveis em casa sempre que possível: ${emCasa.join(', ') || 'nenhum item cadastrado (use comida de verdade básica brasileira)'}. Se precisar sugerir algo fora da despensa, marque "so_despensa": false; se usou só itens em casa, "so_despensa": true.
Meta desta refeição (calibrada pela distribuição${distTxt ? ` [${distTxt}]` : ''}): ${Math.round(alvo.kcal || 500)} kcal, P ${Math.round(alvo.prot || 35)} g, C ${Math.round(alvo.carb || 55)} g, G ${Math.round(alvo.gord || 15)} g.
Saldo restante do dia: ${Math.round(restante?.kcal || 500)} kcal, P ${Math.round(restante?.prot || 35)} g, C ${Math.round(restante?.carb || 55)} g, G ${Math.round(restante?.gord || 15)} g.
Micronutrientes em déficit recente para priorizar: ${lacunasMicros.map((l) => l.nome).join(', ') || 'nenhum específico'}.
${exames ? `Últimos exames de atenção: ${JSON.stringify(exames)}.` : ''}
Para cada sugestão: "titulo" curto, "preparo" em até 2 frases, "justificativa" curta e direta (por quê), "so_despensa" (true/false) e "itens" com gramas EXATAS, kcal, prot, carb, gord, fibra e nome_taco. Responda só o JSON.`);
}

export async function sugerirChefIA(params = {}) {
  const txt = montarPromptChef(params);
  const o = await chamar([{ text: txt }], ESQUEMA_CHEF, { tarefa: 'chef' });
  return (Array.isArray(o?.sugestoes) ? o.sugestoes : []).slice(0, 3).map((s) => ({
    titulo: String(s?.titulo || 'Refeição sugerida').trim().slice(0, 80),
    preparo: String(s?.preparo || '').trim().slice(0, 320),
    justificativa: String(s?.justificativa || '').trim().slice(0, 240),
    soDespensa: s?.so_despensa !== false,
    origem: 'ia',
    itens: normalizarEstimativa({ itens: s?.itens }).itens,
  })).filter((s) => s.itens.length > 0);
}

/** Nutri IA em Diário › "O que comer agora": 3 opções culinariamente reais, saudáveis e alinhadas a hábitos, macros, micros e despensa. */
export function montarPromptComerAgora({ dossie = {}, despensa = [], restante = {}, metaRefeicao = null, refeicao = 'próxima refeição', distribuicao = null, habitos = [], lacunasMicros = [] } = {}) {
  const emCasa = (despensa || []).filter((i) => i.status === 'tem').map((i) => i.nome).slice(0, 40);
  const distTxt = distribuicao ? Object.entries(distribuicao).map(([k, v]) => `${k} ${Math.round(v * 100)}%`).join(', ') : '';
  const habTxt = (habitos || []).slice(0, 12).join(', ');
  const lacTxt = (lacunasMicros || []).slice(0, 4).join(', ');
  const alvoRef = metaRefeicao && metaRefeicao.kcal >= 50
    ? `${Math.round(metaRefeicao.kcal)} kcal, P ${Math.round(metaRefeicao.prot || 0)} g, C ${Math.round(metaRefeicao.carb || 0)} g, G ${Math.round(metaRefeicao.gord || 0)} g`
    : 'proporcional ao saldo restante do dia';
  return montarPromptComPrincipios(`Você é a Nutricionista IA do app Dieta. Sugira 3 opções de refeição/receita REALMENTE saborosas, culinariamente coerentes, práticas e saudáveis para comer AGORA em "${refeicao}".
REGRAS IMPORTANTES:
- Nunca faça combinações estranhas/robóticas (ex.: não misture queijo salgado com iogurte e aveia, nem quantidades irreais como 100 g de aveia crua num lanche).
- Adapte-se aos hábitos saudáveis do usuário quando fizer sentido (ex.: alimentos que ele costuma comer nessa refeição: ${habTxt || 'não informados ainda'}).
- Priorize comida de verdade (NOVA 1) ou ultraprocessados de boa composição proteica/integral quando encaixarem bem; evite ultraprocessados ruins.
- Feche bem proteína por refeição (≥ 0,3 g/kg), fibras e micronutrientes em lacuna (${lacTxt || 'ver dossiê'}).
- Despensa em casa: ${emCasa.join(', ') || 'não cadastrada'}. Use itens da despensa quando tiver em casa ("so_despensa": true), mas NÃO precisa se limitar só a ela — inclua opções interessantes com ingredientes fora da despensa se forem melhores ("so_despensa": false).
Alvo estimado para "${refeicao}": ${alvoRef}.
Saldo restante do dia: ${Math.round(restante?.kcal || 0)} kcal, P ${Math.round(restante?.prot || 0)} g, C ${Math.round(restante?.carb || 0)} g, G ${Math.round(restante?.gord || 0)} g.
${distTxt ? `Distribuição do dia: ${distTxt}.` : ''}
Dossiê integrado (treino, dieta 14d, exames, memória): ${JSON.stringify(dossie)}.
Para cada opção: "titulo" curto e apetitoso, "preparo" (1–2 frases práticas de como montar/preparar), "justificativa" direta explicando POR QUE esta opção faz sentido para os macros, micronutrientes e exames do usuário, "so_despensa" (boolean) e "itens" com gramas EXATAS e realistas, kcal, prot, carb, gord, fibra e nome_taco. Responda só o JSON.`);
}

export async function sugerirComerAgoraIA(params = {}) {
  const txt = montarPromptComerAgora(params);
  const o = await chamar([{ text: txt }], ESQUEMA_CHEF, { tarefa: 'comer-agora' });
  return (Array.isArray(o?.sugestoes) ? o.sugestoes : []).slice(0, 3).map((s) => ({
    titulo: String(s?.titulo || 'Opção sugerida').trim().slice(0, 80),
    preparo: String(s?.preparo || '').trim().slice(0, 260),
    justificativa: String(s?.justificativa || '').trim().slice(0, 280),
    soDespensa: s?.so_despensa !== false,
    origem: 'ia',
    itens: normalizarEstimativa({ itens: s?.itens }).itens,
  })).filter((s) => s.itens.length > 0);
}

/** Compras: análise crítica da despensa (manter, trocar, evitar e o que vale comprar). */
export function montarPromptCompras({ despensa = [], dossie = {}, lacunas = [], exames = null } = {}) {
  const lista = (despensa || []).map((i) => `${i.nome} (${i.categoria}, ${i.status})`).slice(0, 60);
  return montarPromptComPrincipios(`Você é um nutricionista crítico revisando a despensa e lista de compras do usuário.
Itens atuais na despensa: ${lista.join('; ') || 'vazia'}.
Lacunas recentes de micronutrientes: ${(lacunas || []).map((l) => `${l.nome} (${l.pct}%)`).join(', ') || 'nenhuma clara'}.
${exames ? `Exames recentes: ${JSON.stringify(exames)}.` : ''}
Dossiê compacto: ${JSON.stringify({ perfil: dossie?.perfil, dieta14d: dossie?.dieta14d })}.
Classifique de forma curta e direta (sem moralismo):
- "resumo": 1–2 frases críticas sobre a qualidade geral da despensa;
- "manter": até 5 itens bons já em casa ({nome, motivo curto});
- "trocar": até 5 itens que vale substituir ({item, por, motivo curto});
- "evitar": até 4 itens ultraprocessados/ruins se houver ({nome, motivo curto});
- "comprar": até 6 alimentos estratégicos que faltam ({nome, motivo curto}).
Responda só o JSON.`);
}

export async function analisarComprasIA(params = {}) {
  const txt = montarPromptCompras(params);
  const o = await chamar([{ text: txt }], ESQUEMA_COMPRAS, { tarefa: 'compras' });
  const limparLista = (arr, fn, max) => (Array.isArray(arr) ? arr : []).slice(0, max).map(fn).filter(Boolean);
  return {
    resumo: String(o?.resumo || '').trim().slice(0, 320),
    manter: limparLista(o?.manter, (x) => x?.nome ? { nome: String(x.nome).slice(0, 70), motivo: String(x.motivo || '').slice(0, 140) } : null, 5),
    trocar: limparLista(o?.trocar, (x) => x?.item && x?.por ? { item: String(x.item).slice(0, 70), por: String(x.por).slice(0, 80), motivo: String(x.motivo || '').slice(0, 140) } : null, 5),
    evitar: limparLista(o?.evitar, (x) => x?.nome ? { nome: String(x.nome).slice(0, 70), motivo: String(x.motivo || '').slice(0, 140) } : null, 4),
    comprar: limparLista(o?.comprar, (x) => x?.nome ? { nome: String(x.nome).slice(0, 70), motivo: String(x.motivo || '').slice(0, 140) } : null, 6),
  };
}

export async function analiseNutricionistaIA(resumoSaude) {
  const txt = montarPromptComPrincipios(`Você é um nutricionista brasileiro crítico e direto revisando o período (sem diagnóstico médico).
Analise APENAS os números e exames abaixo. Se algum marcador estiver fora da meta (sódio, saturada, trans, NOVA 4, fibra, plantas, proteína/refeição, água ou exames), aponte claramente e diga o que trocar.
Devolva em português do Brasil:
- "resumo": 1–2 frases diretas e críticas;
- "pontosFortes": até 3 itens curtos;
- "ajustes": até 4 itens práticos citando os números;
- "incluir": até 3 alimentos brasileiros fáceis de achar;
- "trocas": até 5 trocas concretas {"tirar", "colocar", "motivo"}.
Dados:\n${JSON.stringify(resumoSaude)}`);
  const o = await chamar([{ text: txt }], ESQUEMA_NUTRI, { tarefa: 'nutricionista' });
  return {
    resumo: String(o?.resumo || '').trim().slice(0, 360),
    pontosFortes: (Array.isArray(o?.pontosFortes) ? o.pontosFortes : []).slice(0, 3).map((x) => String(x).slice(0, 180)),
    ajustes: (Array.isArray(o?.ajustes) ? o.ajustes : []).slice(0, 4).map((x) => String(x).slice(0, 200)),
    incluir: (Array.isArray(o?.incluir) ? o.incluir : []).slice(0, 3).map((x) => String(x).slice(0, 120)),
    trocas: (Array.isArray(o?.trocas) ? o.trocas : []).slice(0, 5)
      .filter((t) => t?.tirar && t?.colocar)
      .map((t) => ({ tirar: String(t.tirar).slice(0, 90), colocar: String(t.colocar).slice(0, 90), motivo: String(t.motivo || '').slice(0, 160) })),
  };
}

const IDS_EXAMES_VALIDOS = [
  'glicemia_jejum', 'hba1c', 'colesterol_total', 'ldl', 'hdl', 'nao_hdl', 'triglicerideos',
  'tgo', 'tgp', 'ggt', 'creatinina', 'acido_urico', 'vitamina_d', 'b12', 'ferritina', 'ferro',
  'tsh', 'pcr_us', 'sodio', 'potassio',
];

/** Lê foto(s) de laudo laboratorial (1–3) e devolve rascunho editável para o usuário conferir antes de salvar. */
export async function lerLaudoExameFoto(blobs) {
  const fotos = (Array.isArray(blobs) ? blobs : [blobs]).slice(0, 3).map((blob) => ({ blob }));
  const txt = `Extraia os resultados de exames laboratoriais visíveis nestas fotos.
NÃO invente valores que não estejam legíveis.
Devolva APENAS JSON válido:
- "data": data da coleta em AAAA-MM-DD (se visível; senão vazio);
- "obs": nota curta sobre legibilidade;
- "valores": lista de objetos {"id", "valor", "unidade", "ref_min", "ref_max"} usando SOMENTE estes ids: ${IDS_EXAMES_VALIDOS.join(', ')}.
Use ponto como decimal. Omita ref_min ou ref_max se não estiverem impressos no laudo.`;
  const o = await chamar([...fotos, { text: txt }], ESQUEMA_LAUDO, { preferirPrivada: true, permitirExterno: true, tarefa: 'ler-laudo' });
  const data = /^\d{4}-\d{2}-\d{2}$/.test(String(o?.data || '').trim()) ? String(o.data).trim() : '';
  const valores = {};
  for (const it of Array.isArray(o?.valores) ? o.valores : []) {
    const id = String(it?.id || '').trim();
    if (!IDS_EXAMES_VALIDOS.includes(id)) continue;
    const v = Number(it?.valor);
    if (!Number.isFinite(v) || v < 0) continue;
    valores[id] = {
      valor: Math.round(v * 1000) / 1000,
      unidade: String(it?.unidade || '').trim().slice(0, 20),
      refMin: it?.ref_min != null && Number.isFinite(Number(it.ref_min)) ? Number(it.ref_min) : null,
      refMax: it?.ref_max != null && Number.isFinite(Number(it.ref_max)) ? Number(it.ref_max) : null,
    };
  }
  return { data, obs: String(o?.obs || '').trim().slice(0, 240), valores };
}

export async function avaliarCorpoIA(blobs, contexto, { permitirExterno = false } = {}) {
  const fotos = (Array.isArray(blobs) ? blobs : [blobs]).slice(0, 3).map((blob) => ({ blob }));
  const idsValidos = ['peito_sup', 'peito_med', 'peito_inf', 'latissimo', 'trap_sup', 'trap_med', 'trap_inf', 'romboides',
    'eretores', 'delt_ant', 'delt_lat', 'delt_post', 'biceps_longa', 'biceps_curta', 'braquial', 'triceps_longa',
    'triceps_lat_med', 'antebraco', 'quad_reto', 'quad_vastos', 'isquiotibiais', 'gluteo_max', 'gluteo_med',
    'adutores', 'pant_gastro', 'pant_soleo', 'reto_abd', 'obliquos'];
  const txt = `Você é um treinador de musculação e avaliação física baseado em evidências (sem diagnóstico médico).
Analise as fotos corporais padronizadas junto às medidas e fase atual: ${JSON.stringify(contexto)}.
Devolva em português do Brasil:
- "resumo": avaliação objetiva e respeitosa em 2 frases;
- "pontosFortes": até 3 grupos/proporções bem desenvolvidos;
- "simetria": observação breve sobre equilíbrio esquerda/direita e postura;
- "prioridadesMusculares": até 4 IDs EXATAMENTE desta lista: ${idsValidos.join(', ')};
- "recomendacaoFase": sugestão prática de foco para a fase atual (bulking/cutting/recomposição/manutenção).
Responda só o JSON.`;
  const o = await chamar([...fotos, { text: txt }], ESQUEMA_AVALIACAO, { preferirPrivada: true, permitirExterno, tarefa: 'avaliacao-corporal' });
  const prios = (Array.isArray(o?.prioridadesMusculares) ? o.prioridadesMusculares : [])
    .map((x) => String(x || '').trim()).filter((id) => idsValidos.includes(id)).slice(0, 4);
  return {
    resumo: String(o?.resumo || '').trim().slice(0, 400),
    pontosFortes: (Array.isArray(o?.pontosFortes) ? o.pontosFortes : []).slice(0, 3).map((x) => String(x).slice(0, 160)),
    simetria: String(o?.simetria || '').trim().slice(0, 260),
    prioridadesMusculares: prios,
    recomendacaoFase: String(o?.recomendacaoFase || '').trim().slice(0, 280),
  };
}

// ---------- Escolher equivalente TBCA/TACO entre candidatos pré-selecionados ----------

const ESQUEMA_EQUIVALENTE = {
  type: 'OBJECT',
  properties: {
    id: S,
    motivo: S,
  },
  required: ['id'],
};

/** Valida estritamente que a resposta da IA escolheu um dos IDs da lista de candidatos. */
export function validarEscolhaEquivalente(resp, candidatos = []) {
  const lista = Array.isArray(candidatos) ? candidatos : [];
  const idsValidos = new Set(lista.map((c) => c?.food?.id || c?.id).filter(Boolean));
  const id = String(resp?.id || '').trim();
  if (!id || !idsValidos.has(id)) return null;
  return {
    id,
    motivo: String(resp?.motivo || '').trim().slice(0, 140),
  };
}

/**
 * Pede à IA para escolher o melhor equivalente de referência SOMENTE entre os candidatos fornecidos
 * (normalmente os 3 melhores encontrados localmente em foods.json TACO/TBCA).
 * Nunca inventa um alimento fora da lista.
 */
export async function escolherEquivalenteIA(produto, candidatos = [], { chamarFn = chamar } = {}) {
  const lista = (Array.isArray(candidatos) ? candidatos : []).slice(0, 3);
  if (!lista.length) throw new Error('Nenhum candidato local disponível para escolher.');
  const resumoCand = lista.map((c) => {
    const f = c.food || c;
    return {
      id: f.id,
      fonte: f.fonte,
      nome: f.nome,
      grupo: f.grupo || '',
      kcal: f.kcal ?? null,
      prot: f.prot ?? null,
      carb: f.carb ?? null,
      gord: f.gord ?? null,
    };
  });
  const resumoProd = {
    nome: String(produto?.nome || '').slice(0, 80),
    marca: String(produto?.marca || '').slice(0, 50),
    categoria: String(produto?.categoria || produto?.grupo || '').slice(0, 50),
    ingredientes: Array.isArray(produto?.ingredientes) ? produto.ingredientes.slice(0, 10) : [],
    kcal: produto?.kcal ?? null,
    prot: produto?.prot ?? null,
    carb: produto?.carb ?? null,
    gord: produto?.gord ?? null,
  };
  const prompt = `Você é um nutricionista brasileiro. Escolha qual candidato da tabela TACO/TBCA é o MELHOR equivalente de referência para estimar micronutrientes do produto abaixo.
REGRAS:
- Devolva APENAS um "id" que exista exatamente na lista CANDIDATOS.
- Priorize semelhança de ingrediente principal, tipo (ex.: integral vs branco, desnatado vs integral) e perfil de macros.
- "motivo": 1 frase curta em português do Brasil (até 18 palavras).

PRODUTO: ${JSON.stringify(resumoProd)}
CANDIDATOS: ${JSON.stringify(resumoCand)}`;
  const o = await chamarFn([{ text: prompt }], ESQUEMA_EQUIVALENTE, { tarefa: 'escolher-equivalente' });
  const validado = validarEscolhaEquivalente(o, lista);
  if (!validado) throw new Error('A IA não escolheu um dos candidatos válidos.');
  return validado;
}
