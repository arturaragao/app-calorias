// exercicios.js — equipamentos de casa, 28 sub-regiões anatômicas e catálogo curado de exercícios em pt-BR
// com pesos biomecânicos por sub-região (1.0 = motor primário principal; 0.3–0.7 = sinergista/estabilizador dinâmico).
// Faixas de volume semanal (MEV/MAV/MRV em séries efetivas equivalentes) inspiradas nas referências de hipertrofia (Israetel / RP).

export const EQUIPAMENTOS = [
  { id: 'barra_olimpica', nome: 'Barra olímpica (20 kg) e anilhas', curto: 'Barra' },
  { id: 'rack_agachamento', nome: 'Rack de agachamento e suporte de supino', curto: 'Rack' },
  { id: 'banco', nome: 'Banco inclinável', curto: 'Banco' },
  { id: 'halteres', nome: 'Halteres ajustáveis (2× até 24 kg)', curto: 'Halteres' },
  { id: 'barra_fixa', nome: 'Barra fixa (com ou sem peso)', curto: 'Barra fixa' },
  { id: 'paralelas', nome: 'Paralelas (com ou sem peso)', curto: 'Paralelas' },
  { id: 'polia_cabo', nome: 'Polia alta e baixa com pegadores', curto: 'Polia/Cabo' },
  { id: 'extensora_flexora', nome: 'Cadeira extensora e flexora', curto: 'Ext./Flex.' },
  { id: 'peso_corporal', nome: 'Peso corporal', curto: 'Corpo' },
  { id: 'maquinas', nome: 'Outras máquinas guiadas (Leg press, peck deck…)', curto: 'Máquinas' },
  { id: 'smith', nome: 'Máquina Smith', curto: 'Smith' },
];

export const EQUIPAMENTOS_PADRAO = [
  'barra_olimpica', 'rack_agachamento', 'banco', 'halteres',
  'barra_fixa', 'paralelas', 'polia_cabo', 'extensora_flexora', 'peso_corporal',
];

export const MODALIDADES_TREINO = {
  academia_casa: {
    id: 'academia_casa',
    nome: 'Academia de casa',
    curto: 'Casa',
    resumo: 'Hack/rack, barra olímpica 20 kg, banco inclinável, halteres 24 kg, barra fixa/paralela com peso, polia alta/baixa e extensora/flexora',
    equipamentos: [...EQUIPAMENTOS_PADRAO],
    qtdHalteres: 2,
    maxHalterKg: 24,
  },
  academia_completa: {
    id: 'academia_completa',
    nome: 'Academia completa',
    curto: 'Academia',
    resumo: 'Todos os equipamentos de academia de rede: máquinas, polias, Smith, barras e halteres',
    equipamentos: EQUIPAMENTOS.map((e) => e.id),
    qtdHalteres: 2,
    maxHalterKg: null,
  },
  halteres_corpo: {
    id: 'halteres_corpo',
    nome: 'Halteres + peso corporal',
    curto: 'Halteres',
    resumo: 'Treino enxuto só com 1 ou 2 halteres (até 24 kg) e peso corporal',
    equipamentos: ['halteres', 'peso_corporal'],
    qtdHalteres: 2,
    maxHalterKg: 24,
  },
};

const PALAVRAS_MINUSCULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'com', 'sem', 'no', 'na', 'nos', 'nas', 'em', 'e', 'ou', 'a', 'o', 'para', 'por', 'ao']);
const SIGLAS_EX = new Set(['RDL', 'OHP', 'OHS', 'LPO', 'CSV', 'Y/T/W']);

/** Formata nome de exercício em Title Case limpo em português (primeira letra de cada palavra maiúscula). */
export function formatarNomeExercicio(nome) {
  const s = String(nome || '').trim();
  if (!s) return '';
  let idx = 0;
  return s.replace(/([(\[/]\s*)?([^\s()\/\[\],]+)/g, (match, pref = '', palavra) => {
    const clean = palavra.toUpperCase();
    const pos = idx++;
    if (SIGLAS_EX.has(clean)) return pref + clean;
    const low = palavra.toLowerCase();
    if (pos > 0 && !pref && PALAVRAS_MINUSCULAS.has(low)) return pref + low;
    return pref + low.charAt(0).toUpperCase() + low.slice(1);
  });
}

export const EXIGEM_DOIS_HALTERES = new Set([
  'supino-reto-halter', 'supino-inclinado-halter', 'supino-declinado-halter',
  'crucifixo-reto-halter', 'crucifixo-inclinado-halter', 'supino-chao-halter',
  'remada-apoiada-halter', 'remada-curvada-halter', 'encolhimento-halter',
  'rdl-halter', 'desenvolvimento-arnold', 'crucifixo-inverso-halter',
  'crucifixo-inverso-peito-apoiado', 'remada-alta-halter',
  'rosca-inclinada-halter', 'rosca-spider-halter', 'farmers-walk',
]);

export const SUBMUSCULOS = [
  // Peitoral
  { id: 'peito_sup', nome: 'Peitoral superior (clavicular)', curto: 'Peito sup.', grupo: 'Peitoral', lado: 'frente', meiaVidaH: 54, mev: 4, mav: 8, mrv: 14 },
  { id: 'peito_med', nome: 'Peitoral médio (esternal)', curto: 'Peito méd.', grupo: 'Peitoral', lado: 'frente', meiaVidaH: 60, mev: 6, mav: 12, mrv: 18 },
  { id: 'peito_inf', nome: 'Peitoral inferior (costal)', curto: 'Peito inf.', grupo: 'Peitoral', lado: 'frente', meiaVidaH: 54, mev: 3, mav: 6, mrv: 12 },
  // Costas
  { id: 'latissimo', nome: 'Latíssimo do dorso (dorsal)', curto: 'Latíssimo', grupo: 'Costas', lado: 'costas', meiaVidaH: 60, mev: 6, mav: 14, mrv: 22 },
  { id: 'trap_sup', nome: 'Trapézio superior', curto: 'Trap. sup.', grupo: 'Costas', lado: 'ambos', meiaVidaH: 48, mev: 2, mav: 8, mrv: 16 },
  { id: 'trap_med', nome: 'Trapézio médio', curto: 'Trap. méd.', grupo: 'Costas', lado: 'costas', meiaVidaH: 48, mev: 4, mav: 10, mrv: 16 },
  { id: 'trap_inf', nome: 'Trapézio inferior', curto: 'Trap. inf.', grupo: 'Costas', lado: 'costas', meiaVidaH: 48, mev: 3, mav: 8, mrv: 14 },
  { id: 'romboides', nome: 'Romboides', curto: 'Romboides', grupo: 'Costas', lado: 'costas', meiaVidaH: 48, mev: 4, mav: 10, mrv: 16 },
  { id: 'eretores', nome: 'Eretores da espinha (lombar)', curto: 'Lombar', grupo: 'Costas', lado: 'costas', meiaVidaH: 72, mev: 4, mav: 8, mrv: 14 },
  // Ombros
  { id: 'delt_ant', nome: 'Deltoide anterior', curto: 'Delt. ant.', grupo: 'Ombros', lado: 'frente', meiaVidaH: 48, mev: 4, mav: 10, mrv: 16 },
  { id: 'delt_lat', nome: 'Deltoide lateral', curto: 'Delt. lat.', grupo: 'Ombros', lado: 'ambos', meiaVidaH: 48, mev: 6, mav: 14, mrv: 22 },
  { id: 'delt_post', nome: 'Deltoide posterior', curto: 'Delt. post.', grupo: 'Ombros', lado: 'costas', meiaVidaH: 48, mev: 5, mav: 12, mrv: 20 },
  // Braços
  { id: 'biceps_longa', nome: 'Bíceps (cabeça longa)', curto: 'Bíceps longa', grupo: 'Braços', lado: 'frente', meiaVidaH: 48, mev: 4, mav: 10, mrv: 18 },
  { id: 'biceps_curta', nome: 'Bíceps (cabeça curta)', curto: 'Bíceps curta', grupo: 'Braços', lado: 'frente', meiaVidaH: 48, mev: 4, mav: 10, mrv: 16 },
  { id: 'braquial', nome: 'Braquial', curto: 'Braquial', grupo: 'Braços', lado: 'frente', meiaVidaH: 48, mev: 3, mav: 8, mrv: 14 },
  { id: 'triceps_longa', nome: 'Tríceps (cabeça longa)', curto: 'Tríc. longa', grupo: 'Braços', lado: 'costas', meiaVidaH: 48, mev: 4, mav: 10, mrv: 16 },
  { id: 'triceps_lat_med', nome: 'Tríceps (lateral/medial)', curto: 'Tríc. lat./méd.', grupo: 'Braços', lado: 'costas', meiaVidaH: 48, mev: 4, mav: 10, mrv: 16 },
  { id: 'antebraco', nome: 'Antebraço e pegada', curto: 'Antebraço', grupo: 'Braços', lado: 'ambos', meiaVidaH: 48, mev: 3, mav: 8, mrv: 14 },
  // Pernas
  { id: 'quad_reto', nome: 'Quadríceps (reto femoral)', curto: 'Reto femoral', grupo: 'Pernas', lado: 'frente', meiaVidaH: 66, mev: 4, mav: 10, mrv: 16 },
  { id: 'quad_vastos', nome: 'Quadríceps (vastos)', curto: 'Vastos', grupo: 'Pernas', lado: 'frente', meiaVidaH: 72, mev: 6, mav: 12, mrv: 20 },
  { id: 'isquiotibiais', nome: 'Isquiotibiais (posterior)', curto: 'Posteriores', grupo: 'Pernas', lado: 'costas', meiaVidaH: 72, mev: 6, mav: 12, mrv: 18 },
  { id: 'gluteo_max', nome: 'Glúteo máximo', curto: 'Glút. máx.', grupo: 'Pernas', lado: 'costas', meiaVidaH: 72, mev: 4, mav: 12, mrv: 20 },
  { id: 'gluteo_med', nome: 'Glúteo médio', curto: 'Glút. méd.', grupo: 'Pernas', lado: 'costas', meiaVidaH: 54, mev: 2, mav: 6, mrv: 12 },
  { id: 'adutores', nome: 'Adutores da coxa', curto: 'Adutores', grupo: 'Pernas', lado: 'frente', meiaVidaH: 60, mev: 3, mav: 8, mrv: 14 },
  { id: 'pant_gastro', nome: 'Panturrilha (gastrocnêmio)', curto: 'Gastrocnêmio', grupo: 'Pernas', lado: 'costas', meiaVidaH: 48, mev: 4, mav: 10, mrv: 16 },
  { id: 'pant_soleo', nome: 'Panturrilha (sóleo)', curto: 'Sóleo', grupo: 'Pernas', lado: 'costas', meiaVidaH: 48, mev: 3, mav: 8, mrv: 14 },
  // Core
  { id: 'reto_abd', nome: 'Reto abdominal', curto: 'Abdômen', grupo: 'Core', lado: 'frente', meiaVidaH: 48, mev: 4, mav: 10, mrv: 16 },
  { id: 'obliquos', nome: 'Oblíquos', curto: 'Oblíquos', grupo: 'Core', lado: 'frente', meiaVidaH: 48, mev: 2, mav: 6, mrv: 12 },
];

export const SUBMUSCULO_POR_ID = Object.fromEntries(SUBMUSCULOS.map((s) => [s.id, s]));

// helper conciso para declarar exercícios
const ex = (id, nome, categoria, equipamentos, composto, faixaReps, descansoS, submusculos, dica = '', aliases = []) => ({
  id, nome: formatarNomeExercicio(nome), categoria, equipamentos, composto, faixaReps, descansoS, submusculos, dica, aliases,
});

export const EXERCICIOS = [
  // ---------- Peitoral ----------
  ex('supino-reto-barra', 'Supino reto com barra', 'Peitoral', ['barra_olimpica', 'rack_agachamento', 'banco'], true, [6, 10], 120,
    { peito_med: 1.0, peito_inf: 0.6, peito_sup: 0.4, delt_ant: 0.6, triceps_lat_med: 0.5, triceps_longa: 0.3 },
    'Escápulas retraídas e pés firmes no chão.', ['bench press', 'barbell bench press']),
  ex('supino-inclinado-barra', 'Supino inclinado com barra', 'Peitoral', ['barra_olimpica', 'rack_agachamento', 'banco'], true, [6, 10], 120,
    { peito_sup: 1.0, peito_med: 0.5, delt_ant: 0.7, triceps_lat_med: 0.45, triceps_longa: 0.3 },
    'Banco a 30° maximiza as fibras claviculares sem sobrecarregar o ombro.', ['incline bench press']),
  ex('supino-declinado-barra', 'Supino declinado com barra', 'Peitoral', ['barra_olimpica', 'rack_agachamento', 'banco'], true, [6, 10], 120,
    { peito_inf: 1.0, peito_med: 0.7, delt_ant: 0.4, triceps_lat_med: 0.5 },
    'Foca a porção costal do peitoral.', ['decline bench press']),
  ex('supino-pegada-fechada', 'Supino pegada fechada', 'Peitoral', ['barra_olimpica', 'rack_agachamento', 'banco'], true, [6, 10], 105,
    { triceps_lat_med: 1.0, triceps_longa: 0.6, peito_med: 0.6, peito_inf: 0.3, delt_ant: 0.5 },
    'Mãos na largura dos ombros, cotovelos próximos ao tronco.', ['close grip bench press']),
  ex('supino-reto-halter', 'Supino reto com halteres', 'Peitoral', ['halteres', 'banco'], true, [8, 12], 90,
    { peito_med: 1.0, peito_inf: 0.5, peito_sup: 0.4, delt_ant: 0.5, triceps_lat_med: 0.4 },
    'Desça até sentir leve alongamento no peitoral.', ['dumbbell bench press', 'bench press']),
  ex('supino-inclinado-halter', 'Supino inclinado com halteres', 'Peitoral', ['halteres', 'banco'], true, [8, 12], 90,
    { peito_sup: 1.0, peito_med: 0.5, delt_ant: 0.65, triceps_lat_med: 0.4 },
    'Inclinação 30°, cotovelos a ~45° do tronco.', ['incline dumbbell bench press', 'incline bench press']),
  ex('supino-declinado-halter', 'Supino declinado com halteres', 'Peitoral', ['halteres', 'banco'], true, [8, 12], 90,
    { peito_inf: 1.0, peito_med: 0.65, delt_ant: 0.35, triceps_lat_med: 0.4 },
    'Ótimo controle articular no final da amplitude.', ['decline dumbbell press', 'decline bench press']),
  ex('crucifixo-reto-halter', 'Crucifixo reto com halteres', 'Peitoral', ['halteres', 'banco'], false, [10, 15], 60,
    { peito_med: 1.0, peito_sup: 0.35, peito_inf: 0.4, delt_ant: 0.3 },
    'Cotovelos levemente flexionados durante todo o arco.', ['dumbbell fly', 'chest fly']),
  ex('crucifixo-inclinado-halter', 'Crucifixo inclinado com halteres', 'Peitoral', ['halteres', 'banco'], false, [10, 15], 60,
    { peito_sup: 1.0, peito_med: 0.4, delt_ant: 0.4 },
    'Banco a 30° enfatizando alongamento clavicular.', ['incline dumbbell fly']),
  ex('pullover-halter', 'Pullover com halter', 'Peitoral', ['halteres', 'banco'], false, [10, 15], 75,
    { peito_inf: 0.7, peito_med: 0.5, latissimo: 0.85, triceps_longa: 0.5 },
    'Mantém tensão tanto no peitoral inferior quanto no dorsal.', ['dumbbell pullover']),
  ex('flexao-braco', 'Flexão de braço', 'Peitoral', ['peso_corporal'], true, [10, 20], 60,
    { peito_med: 0.9, peito_inf: 0.5, peito_sup: 0.35, delt_ant: 0.55, triceps_lat_med: 0.5, reto_abd: 0.4 },
    'Corpo rígido em prancha; peito toca próximo ao chão.', ['push up', 'push-up']),
  ex('flexao-inclinada-pes', 'Flexão declinada (pés elevados)', 'Peitoral', ['peso_corporal', 'banco'], true, [8, 16], 60,
    { peito_sup: 0.95, peito_med: 0.45, delt_ant: 0.65, triceps_lat_med: 0.45, reto_abd: 0.4 },
    'Pés no banco direcionam mais carga para a porção superior.', ['decline push up']),
  ex('flexao-inclinada-maos', 'Flexão inclinada (mãos no banco)', 'Peitoral', ['peso_corporal', 'banco'], true, [10, 20], 60,
    { peito_inf: 0.9, peito_med: 0.65, delt_ant: 0.4, triceps_lat_med: 0.4 },
    'Mais leve, excelente para finalizar ou trabalhar porção inferior.', ['incline push up']),
  ex('supino-chao-barra', 'Floor press com barra', 'Peitoral', ['barra_olimpica'], true, [6, 10], 105,
    { triceps_lat_med: 0.85, peito_med: 0.85, peito_inf: 0.4, delt_ant: 0.5 },
    'Pausa rápida dos cotovelos no chão melhora a força de bloqueio.', ['floor press']),
  ex('supino-chao-halter', 'Floor press com halteres', 'Peitoral', ['halteres'], true, [8, 12], 90,
    { triceps_lat_med: 0.8, peito_med: 0.85, delt_ant: 0.45 },
    'Ideal quando não há banco livre.', ['dumbbell floor press']),

  // ---------- LPO / Olímpicos ----------
  ex('arranco-completo', 'Arranco (Snatch)', 'LPO', ['barra_olimpica'], true, [1, 3], 150,
    { gluteo_max: 0.9, quad_vastos: 0.8, isquiotibiais: 0.7, trap_sup: 0.95, trap_med: 0.5, trap_inf: 0.5, delt_lat: 0.6, eretores: 0.85, antebraco: 0.6, pant_gastro: 0.5 },
    'Tripla extensão explosiva; recepção firme acima da cabeça.', ['snatch']),
  ex('power-snatch', 'Power snatch (Arranco em potência)', 'LPO', ['barra_olimpica'], true, [2, 4], 135,
    { gluteo_max: 0.85, isquiotibiais: 0.75, quad_vastos: 0.7, trap_sup: 0.95, delt_lat: 0.55, eretores: 0.8, antebraco: 0.6 },
    'Recebe acima do paralelo; foco em velocidade de extensão.', ['power snatch']),
  ex('hang-power-snatch', 'Hang power snatch', 'LPO', ['barra_olimpica'], true, [2, 5], 120,
    { trap_sup: 0.9, isquiotibiais: 0.75, gluteo_max: 0.8, eretores: 0.75, delt_lat: 0.5, antebraco: 0.55 },
    'Saída da altura do joelho/quadril; aceleração vertical.', ['hang snatch']),
  ex('arremesso-clean-jerk', 'Arremesso (Clean & Jerk)', 'LPO', ['barra_olimpica'], true, [1, 3], 180,
    { quad_vastos: 0.95, gluteo_max: 0.95, isquiotibiais: 0.7, trap_sup: 0.9, eretores: 0.85, delt_ant: 0.8, triceps_lat_med: 0.6, reto_abd: 0.6, pant_gastro: 0.5 },
    'Combina força de pernas, potência de quadril e estabilidade overhead.', ['clean and jerk']),
  ex('power-clean', 'Power clean', 'LPO', ['barra_olimpica'], true, [2, 5], 135,
    { gluteo_max: 0.95, isquiotibiais: 0.8, quad_vastos: 0.75, trap_sup: 0.9, eretores: 0.8, antebraco: 0.65, pant_gastro: 0.5 },
    'Puxe próximo ao corpo e gire rápido os cotovelos.', ['power clean']),
  ex('hang-clean', 'Hang clean', 'LPO', ['barra_olimpica'], true, [3, 5], 120,
    { gluteo_max: 0.85, isquiotibiais: 0.8, trap_sup: 0.9, quad_vastos: 0.7, eretores: 0.75, antebraco: 0.6 },
    'Excelente para velocidade de recepção no rack frontal.', ['hang clean']),
  ex('clean-pull', 'Puxada de clean (Clean pull)', 'LPO', ['barra_olimpica'], true, [3, 5], 120,
    { trap_sup: 1.0, eretores: 0.9, gluteo_max: 0.9, isquiotibiais: 0.8, quad_vastos: 0.65, antebraco: 0.75 },
    'Mantenha os braços longos até a extensão máxima do quadril.', ['clean pull']),
  ex('snatch-pull', 'Puxada de arranco (Snatch pull)', 'LPO', ['barra_olimpica'], true, [3, 5], 120,
    { trap_sup: 1.0, trap_med: 0.6, eretores: 0.9, isquiotibiais: 0.85, gluteo_max: 0.9, antebraco: 0.7 },
    'Pegada aberta exige grande trabalho de trapézio e dorsal.', ['snatch pull']),
  ex('push-press', 'Push press', 'LPO', ['barra_olimpica', 'rack_agachamento'], true, [3, 6], 120,
    { delt_ant: 1.0, delt_lat: 0.5, triceps_lat_med: 0.75, triceps_longa: 0.5, trap_sup: 0.5, quad_vastos: 0.45, reto_abd: 0.5 },
    'Impulso curto de joelhos e bloqueio firme acima da cabeça.', ['push press']),
  ex('split-jerk', 'Split jerk (Tesoura)', 'LPO', ['barra_olimpica', 'rack_agachamento'], true, [2, 4], 135,
    { delt_ant: 0.9, triceps_lat_med: 0.65, quad_vastos: 0.65, gluteo_max: 0.6, trap_sup: 0.55, reto_abd: 0.65, obliquos: 0.45 },
    'Pés em base estável antes de recuperar primeiro o pé da frente.', ['split jerk']),
  ex('overhead-squat', 'Agachamento overhead (OHS)', 'LPO', ['barra_olimpica', 'rack_agachamento'], true, [3, 6], 135,
    { quad_vastos: 0.95, gluteo_max: 0.85, trap_inf: 0.75, trap_med: 0.65, delt_lat: 0.6, delt_ant: 0.5, eretores: 0.8, reto_abd: 0.7, adutores: 0.5 },
    'Exige grande mobilidade torácica, de ombros e tornozelos.', ['overhead squat']),
  ex('thruster-barra', 'Thruster com barra', 'LPO', ['barra_olimpica', 'rack_agachamento'], true, [6, 10], 120,
    { quad_vastos: 0.95, gluteo_max: 0.85, delt_ant: 0.9, triceps_lat_med: 0.6, reto_abd: 0.6, trap_sup: 0.4 },
    'Agachamento frontal contínuo até o desenvolvimento.', ['thruster']),

  // ---------- Costas ----------
  ex('barra-fixa-pronada', 'Barra fixa pronada', 'Costas', ['barra_fixa'], true, [5, 10], 120,
    { latissimo: 1.0, romboides: 0.55, trap_inf: 0.55, trap_med: 0.45, delt_post: 0.4, biceps_longa: 0.45, braquial: 0.45, antebraco: 0.6 },
    'Inicie deprimindo as escápulas; peito em direção à barra.', ['pull up', 'pull-up']),
  ex('barra-fixa-supinada', 'Barra fixa supinada (Chin-up)', 'Costas', ['barra_fixa'], true, [5, 10], 120,
    { latissimo: 0.95, biceps_curta: 0.85, biceps_longa: 0.65, braquial: 0.5, peito_inf: 0.3, antebraco: 0.55 },
    'Recruta fortemente o bíceps junto com a porção baixa do dorsal.', ['chin up', 'chin-up']),
  ex('barra-fixa-neutra', 'Barra fixa pegada neutra', 'Costas', ['barra_fixa'], true, [6, 12], 105,
    { latissimo: 1.0, braquial: 0.7, biceps_longa: 0.55, romboides: 0.45, trap_inf: 0.45, antebraco: 0.55 },
    'Mais confortável para ombros e cotovelos.', ['neutral grip pull up']),
  ex('remada-curvada-barra', 'Remada curvada com barra', 'Costas', ['barra_olimpica'], true, [6, 10], 105,
    { latissimo: 0.95, trap_med: 0.75, romboides: 0.8, delt_post: 0.6, eretores: 0.65, biceps_longa: 0.45, braquial: 0.4, antebraco: 0.5 },
    'Tronco a ~45°, puxe na linha do umbigo.', ['barbell row', 'bent over row']),
  ex('remada-pendlay', 'Remada Pendlay', 'Costas', ['barra_olimpica'], true, [5, 8], 120,
    { trap_med: 0.9, romboides: 0.9, latissimo: 0.85, delt_post: 0.65, eretores: 0.7, biceps_longa: 0.4, antebraco: 0.55 },
    'Tronco paralelo ao chão; barra sai morta do piso a cada rep.', ['pendlay row']),
  ex('remada-yates', 'Remada Yates (supinada)', 'Costas', ['barra_olimpica'], true, [8, 12], 90,
    { latissimo: 1.0, biceps_curta: 0.65, trap_sup: 0.45, romboides: 0.55, eretores: 0.45 },
    'Tronco mais ereto (~70°), ênfase no latíssimo e bíceps.', ['yates row']),
  ex('remada-unilateral-halter', 'Remada unilateral com halter (serrote)', 'Costas', ['halteres', 'banco'], true, [8, 12], 75,
    { latissimo: 1.0, romboides: 0.6, trap_med: 0.55, delt_post: 0.5, biceps_longa: 0.45, obliquos: 0.35, antebraco: 0.5 },
    'Leve halter em arco até o quadril para máxima contração do dorsal.', ['dumbbell row', 'one arm dumbbell row']),
  ex('remada-apoiada-halter', 'Remada peito apoiado com halteres', 'Costas', ['halteres', 'banco'], true, [8, 12], 75,
    { trap_med: 0.9, romboides: 0.9, delt_post: 0.7, latissimo: 0.75, biceps_longa: 0.4 },
    'Banco a 30–45° remove carga lombar e isola a parte alta das costas.', ['chest supported row']),
  ex('remada-curvada-halter', 'Remada curvada com halteres', 'Costas', ['halteres'], true, [8, 12], 75,
    { latissimo: 0.9, trap_med: 0.7, romboides: 0.7, delt_post: 0.55, eretores: 0.5, biceps_longa: 0.4 },
    'Permite rotação natural dos punhos durante a puxada.', ['bent over dumbbell row']),
  ex('encolhimento-barra', 'Encolhimento com barra', 'Costas', ['barra_olimpica'], false, [8, 14], 75,
    { trap_sup: 1.0, antebraco: 0.65 },
    'Eleve os ombros em linha vertical e segure 1 s no topo.', ['barbell shrug']),
  ex('encolhimento-halter', 'Encolhimento com halteres', 'Costas', ['halteres'], false, [10, 15], 60,
    { trap_sup: 1.0, antebraco: 0.6 },
    'Permite alinhar melhor as fibras do trapézio superior.', ['dumbbell shrug']),
  ex('crucifixo-inverso-banco', 'Y/T/W inclinado (trapézio inferior)', 'Costas', ['halteres', 'banco'], false, [12, 16], 60,
    { trap_inf: 1.0, trap_med: 0.75, romboides: 0.65, delt_post: 0.65 },
    'Cargas leves; essencial para saúde escapular.', ['y raise', 'prone y raise']),
  ex('levantamento-terra', 'Levantamento terra convencional', 'Costas', ['barra_olimpica'], true, [3, 6], 180,
    { eretores: 1.0, gluteo_max: 0.95, isquiotibiais: 0.9, trap_sup: 0.75, trap_med: 0.55, quad_vastos: 0.55, antebraco: 0.85, latissimo: 0.45 },
    'Barra rente à canela; trave o core antes de tirar do chão.', ['deadlift']),
  ex('levantamento-terra-sumo', 'Levantamento terra sumô', 'Costas', ['barra_olimpica'], true, [3, 6], 180,
    { gluteo_max: 0.95, adutores: 0.85, quad_vastos: 0.75, eretores: 0.8, isquiotibiais: 0.7, trap_sup: 0.6, antebraco: 0.8 },
    'Base aberta, tronco mais vertical, grande demanda de adutores e glúteo.', ['sumo deadlift']),
  ex('levantamento-terra-romeno', 'Terra romeno com barra (RDL)', 'Costas', ['barra_olimpica'], true, [6, 10], 120,
    { isquiotibiais: 1.0, gluteo_max: 0.9, eretores: 0.8, antebraco: 0.65, trap_sup: 0.4 },
    'Desça empurrando o quadril para trás com joelhos semi-flexionados.', ['romanian deadlift', 'rdl']),
  ex('rdl-halter', 'Terra romeno com halteres (RDL)', 'Costas', ['halteres'], true, [8, 12], 90,
    { isquiotibiais: 1.0, gluteo_max: 0.85, eretores: 0.65, antebraco: 0.5 },
    'Halteres rentes às coxas; foco no alongamento dos posteriores.', ['dumbbell rdl']),
  ex('bom-dia-barra', 'Good morning com barra', 'Costas', ['barra_olimpica', 'rack_agachamento'], true, [6, 10], 105,
    { eretores: 0.95, isquiotibiais: 0.9, gluteo_max: 0.8 },
    'Coluna neutra do início ao fim; controle a descida.', ['good morning']),
  ex('rack-pull', 'Rack pull (terra parcial)', 'Costas', ['barra_olimpica', 'rack_agachamento'], true, [4, 8], 150,
    { trap_sup: 0.95, trap_med: 0.75, eretores: 0.95, gluteo_max: 0.75, antebraco: 0.9 },
    'Excelente sobrecarga para parte alta das costas e pegada.', ['rack pull']),

  // ---------- Ombros ----------
  ex('desenvolvimento-barra', 'Desenvolvimento militar (OHP)', 'Ombros', ['barra_olimpica', 'rack_agachamento'], true, [5, 10], 120,
    { delt_ant: 1.0, delt_lat: 0.55, triceps_lat_med: 0.65, triceps_longa: 0.45, trap_inf: 0.4, trap_sup: 0.4, reto_abd: 0.45 },
    'Glúteos e abdômen firmes; passe a cabeça sob a barra no topo.', ['overhead press', 'military press', 'ohp']),
  ex('desenvolvimento-halter', 'Desenvolvimento com halteres', 'Ombros', ['halteres', 'banco'], true, [8, 12], 90,
    { delt_ant: 1.0, delt_lat: 0.6, triceps_lat_med: 0.55, triceps_longa: 0.4 },
    'Leve rotação escapular protege o espaço subacromial.', ['dumbbell shoulder press']),
  ex('desenvolvimento-arnold', 'Desenvolvimento Arnold', 'Ombros', ['halteres', 'banco'], true, [8, 12], 90,
    { delt_ant: 0.95, delt_lat: 0.75, triceps_lat_med: 0.45 },
    'Rotação suave durante a subida recruta bem lateral e anterior.', ['arnold press']),
  ex('elevacao-lateral-halter', 'Elevação lateral com halteres', 'Ombros', ['halteres'], false, [12, 20], 60,
    { delt_lat: 1.0, trap_sup: 0.35 },
    'Suba no plano escapular (~30° à frente) até a altura do ombro.', ['lateral raise']),
  ex('elevacao-lateral-inclinada', 'Elevação lateral apoiada no banco', 'Ombros', ['halteres', 'banco'], false, [12, 18], 60,
    { delt_lat: 1.0, delt_post: 0.3 },
    'Mais tensão no ponto de alongamento inicial.', ['incline lateral raise']),
  ex('elevacao-frontal-halter', 'Elevação frontal com halteres', 'Ombros', ['halteres'], false, [10, 15], 60,
    { delt_ant: 1.0, peito_sup: 0.3 },
    'Controle a descida sem balançar o tronco.', ['front raise']),
  ex('crucifixo-inverso-halter', 'Crucifixo inverso com halteres', 'Ombros', ['halteres'], false, [12, 20], 60,
    { delt_post: 1.0, trap_med: 0.6, romboides: 0.55 },
    'Braços em leve curva; foque em afastar os halteres lateralmente.', ['rear delt fly', 'reverse fly']),
  ex('crucifixo-inverso-peito-apoiado', 'Crucifixo inverso peito apoiado', 'Ombros', ['halteres', 'banco'], false, [12, 20], 60,
    { delt_post: 1.0, trap_med: 0.65, romboides: 0.6 },
    'Remove impulso e concentra o estímulo no deltoide posterior.', ['chest supported rear delt fly']),
  ex('remada-alta-halter', 'Remada alta com halteres (aberta)', 'Ombros', ['halteres'], true, [10, 15], 75,
    { delt_lat: 0.9, trap_sup: 0.8, delt_ant: 0.45, braquial: 0.35 },
    'Mãos mais afastadas evitam impacto no ombro.', ['upright row']),
  ex('remada-alta-barra', 'Remada alta com barra', 'Ombros', ['barra_olimpica'], true, [8, 12], 75,
    { trap_sup: 0.85, delt_lat: 0.85, delt_ant: 0.45, biceps_longa: 0.3 },
    'Pegada na largura dos ombros ou um pouco mais aberta.', ['barbell upright row']),

  // ---------- Braços ----------
  ex('rosca-direta-barra', 'Rosca direta com barra', 'Braços', ['barra_olimpica'], false, [8, 12], 75,
    { biceps_curta: 0.95, biceps_longa: 0.85, braquial: 0.55, antebraco: 0.45 },
    'Cotovelos fixos ao lado das costelas.', ['barbell curl']),
  ex('rosca-alternada-halter', 'Rosca alternada com halteres', 'Braços', ['halteres'], false, [8, 12], 60,
    { biceps_longa: 0.9, biceps_curta: 0.9, braquial: 0.5, antebraco: 0.4 },
    'Supine completamente o antebraço durante a subida.', ['dumbbell curl', 'bicep curl']),
  ex('rosca-inclinada-halter', 'Rosca inclinada no banco', 'Braços', ['halteres', 'banco'], false, [10, 14], 60,
    { biceps_longa: 1.0, biceps_curta: 0.7, braquial: 0.4 },
    'Banco a 45° alonga fortemente a cabeça longa do bíceps.', ['incline dumbbell curl']),
  ex('rosca-spider-halter', 'Rosca spider / peito apoiado', 'Braços', ['halteres', 'banco'], false, [10, 15], 60,
    { biceps_curta: 1.0, biceps_longa: 0.65, braquial: 0.5 },
    'Ombro à frente do tronco dá pico máximo à cabeça curta.', ['spider curl']),
  ex('rosca-martelo', 'Rosca martelo com halteres', 'Braços', ['halteres'], false, [10, 14], 60,
    { braquial: 1.0, biceps_longa: 0.65, antebraco: 0.8 },
    'Constrói espessura lateral do braço e força de antebraço.', ['hammer curl']),
  ex('rosca-inversa-barra', 'Rosca inversa com barra', 'Braços', ['barra_olimpica'], false, [10, 15], 60,
    { antebraco: 1.0, braquial: 0.85, biceps_longa: 0.35 },
    'Forte ênfase nos extensores do punho e braquiorradial.', ['reverse curl']),
  ex('rosca-concentrada', 'Rosca concentrada', 'Braços', ['halteres', 'banco'], false, [10, 15], 60,
    { biceps_curta: 1.0, biceps_longa: 0.7, braquial: 0.45 },
    'Zero balanço; excelente conexão mente-músculo.', ['concentration curl']),
  ex('rosca-punho-halter', 'Rosca de punho com halteres', 'Braços', ['halteres', 'banco'], false, [12, 20], 45,
    { antebraco: 1.0 },
    'Antebraços apoiados no banco; amplitude completa.', ['wrist curl']),
  ex('triceps-testa-barra', 'Tríceps testa com barra', 'Braços', ['barra_olimpica', 'banco'], false, [8, 12], 75,
    { triceps_longa: 0.9, triceps_lat_med: 0.9 },
    'Desça atrás da linha da testa para alongar a cabeça longa.', ['skullcrusher', 'skull crusher']),
  ex('triceps-testa-halter', 'Tríceps testa com halteres', 'Braços', ['halteres', 'banco'], false, [10, 14], 60,
    { triceps_longa: 0.9, triceps_lat_med: 0.9 },
    'Pegada neutra reduz desconforto nos cotovelos.', ['dumbbell skullcrusher']),
  ex('triceps-frances-halter', 'Tríceps francês com halter', 'Braços', ['halteres', 'banco'], false, [10, 15], 60,
    { triceps_longa: 1.0, triceps_lat_med: 0.65 },
    'Alongamento overhead é o maior estímulo para a cabeça longa.', ['overhead tricep extension']),
  ex('triceps-coice-halter', 'Tríceps coice com halteres', 'Braços', ['halteres', 'banco'], false, [12, 16], 45,
    { triceps_lat_med: 0.95, triceps_longa: 0.45 },
    'Segure 1 s no pico de extensão.', ['tricep kickback']),
  ex('mergulho-banco', 'Mergulho no banco', 'Braços', ['peso_corporal', 'banco'], true, [10, 18], 60,
    { triceps_lat_med: 0.95, triceps_longa: 0.55, peito_inf: 0.45, delt_ant: 0.45 },
    'Não desça além de 90° no cotovelo para preservar o ombro.', ['bench dip', 'dips']),
  ex('flexao-diamante', 'Flexão diamante', 'Braços', ['peso_corporal'], true, [8, 16], 60,
    { triceps_lat_med: 0.95, triceps_longa: 0.5, peito_med: 0.55, delt_ant: 0.4 },
    'Ótimo composto de tríceps com peso corporal.', ['diamond push up']),

  // ---------- Pernas ----------
  ex('agachamento-livre', 'Agachamento livre (Back squat)', 'Pernas', ['barra_olimpica', 'rack_agachamento'], true, [5, 10], 150,
    { quad_vastos: 1.0, quad_reto: 0.55, gluteo_max: 0.9, adutores: 0.65, eretores: 0.65, reto_abd: 0.45 },
    'Desça mantendo joelhos acompanhando a ponta dos pés.', ['squat', 'barbell squat', 'back squat']),
  ex('agachamento-frontal', 'Agachamento frontal (Front squat)', 'Pernas', ['barra_olimpica', 'rack_agachamento'], true, [5, 8], 135,
    { quad_vastos: 1.0, quad_reto: 0.65, gluteo_max: 0.75, eretores: 0.75, trap_med: 0.45, reto_abd: 0.65 },
    'Cotovelos altos e tronco vertical; ótimo transfer para o LPO.', ['front squat']),
  ex('agachamento-pausa', 'Agachamento com pausa (2 s)', 'Pernas', ['barra_olimpica', 'rack_agachamento'], true, [4, 6], 150,
    { quad_vastos: 1.0, gluteo_max: 0.9, adutores: 0.7, eretores: 0.65, reto_abd: 0.55 },
    'Pausa firme lá embaixo elimina o reflexo elástico.', ['paused squat']),
  ex('agachamento-goblet', 'Agachamento goblet com halter', 'Pernas', ['halteres'], true, [10, 15], 75,
    { quad_vastos: 0.9, quad_reto: 0.5, gluteo_max: 0.7, adutores: 0.45, reto_abd: 0.5 },
    'Excelente para aquecer ou acumular volume metabólico.', ['goblet squat']),
  ex('agachamento-bulgaro-halter', 'Agachamento búlgaro com halteres', 'Pernas', ['halteres', 'banco'], true, [8, 12], 90,
    { gluteo_max: 0.95, quad_vastos: 0.95, quad_reto: 0.55, gluteo_med: 0.7, adutores: 0.5 },
    'Corrige assimetrias esquerda × direita com eficiência.', ['bulgarian split squat']),
  ex('agachamento-bulgaro-barra', 'Agachamento búlgaro com barra', 'Pernas', ['barra_olimpica', 'rack_agachamento', 'banco'], true, [6, 10], 105,
    { gluteo_max: 0.95, quad_vastos: 0.95, gluteo_med: 0.7, eretores: 0.5, adutores: 0.5 },
    'Grande estabilidade exigida de core e glúteo médio.', ['barbell bulgarian split squat']),
  ex('afundo-barra', 'Afundo / Passada com barra', 'Pernas', ['barra_olimpica', 'rack_agachamento'], true, [8, 12], 90,
    { quad_vastos: 0.9, quad_reto: 0.6, gluteo_max: 0.85, gluteo_med: 0.65, isquiotibiais: 0.4 },
    'Passo firme e controle excêntrico do joelho de trás.', ['barbell lunge']),
  ex('afundo-halter', 'Afundo / Passada com halteres', 'Pernas', ['halteres'], true, [10, 14], 75,
    { quad_vastos: 0.9, quad_reto: 0.55, gluteo_max: 0.85, gluteo_med: 0.65, antebraco: 0.35 },
    'Passo maior ativa mais glúteo; menor ativa mais quadríceps.', ['dumbbell lunge']),
  ex('step-up-halter', 'Step-up no banco com halteres', 'Pernas', ['halteres', 'banco'], true, [10, 12], 75,
    { gluteo_max: 0.9, quad_vastos: 0.85, gluteo_med: 0.7 },
    'Empurre pela perna de cima sem se impulsionar pela de baixo.', ['step up']),
  ex('stiff-barra', 'Stiff com barra', 'Pernas', ['barra_olimpica'], true, [8, 12], 105,
    { isquiotibiais: 1.0, gluteo_max: 0.85, eretores: 0.8, antebraco: 0.55 },
    'Joelhos quase estendidos; máxima tensão excêntrica no posterior.', ['stiff legged deadlift']),
  ex('stiff-unilateral-halter', 'Stiff unilateral com halter', 'Pernas', ['halteres'], true, [10, 12], 75,
    { isquiotibiais: 0.95, gluteo_max: 0.85, gluteo_med: 0.75, obliquos: 0.4 },
    'Ótimo para estabilidade pélvica e assimetria de posteriores.', ['single leg rdl']),
  ex('flexora-halter', 'Flexão de perna com halter (no banco)', 'Pernas', ['halteres', 'banco'], false, [10, 15], 60,
    { isquiotibiais: 1.0 },
    'Prenda um halter leve entre os pés; excelente isolador caseiro.', ['dumbbell leg curl']),
  ex('sissy-squat-livre', 'Agachamento sissy / extensão de joelho', 'Pernas', ['peso_corporal'], false, [10, 15], 60,
    { quad_reto: 1.0, quad_vastos: 0.85 },
    'Segure no rack; isola bem o reto femoral.', ['sissy squat']),
  ex('elevacao-pelvica-barra', 'Elevação pélvica com barra (Hip thrust)', 'Pernas', ['barra_olimpica', 'banco'], true, [8, 12], 105,
    { gluteo_max: 1.0, isquiotibiais: 0.5, gluteo_med: 0.45, adutores: 0.35 },
    'Pausa de 1 s no topo com retroversão pélvica.', ['hip thrust']),
  ex('ponte-gluteo-unilateral', 'Ponte de glúteo unilateral', 'Pernas', ['peso_corporal'], false, [12, 16], 60,
    { gluteo_max: 0.9, gluteo_med: 0.65, isquiotibiais: 0.5 },
    'Ótima ativação antes do agachamento ou terra.', ['single leg glute bridge']),
  ex('abducao-quadril-lateral', 'Elevação lateral de perna (glúteo médio)', 'Pernas', ['peso_corporal'], false, [15, 20], 45,
    { gluteo_med: 1.0 },
    'Movimento lento e controlado sem girar a pelve.', ['side lying leg raise']),
  ex('cossack-squat', 'Agachamento cossaco', 'Pernas', ['peso_corporal'], true, [8, 12], 60,
    { adutores: 1.0, gluteo_max: 0.7, gluteo_med: 0.65, quad_vastos: 0.65 },
    'Excelente para adutores e mobilidade de quadril.', ['cossack squat']),
  ex('panturrilha-pe-barra', 'Panturrilha em pé com barra', 'Pernas', ['barra_olimpica', 'rack_agachamento'], false, [12, 20], 60,
    { pant_gastro: 1.0, pant_soleo: 0.45 },
    'Pausa de 1 s embaixo alongando antes de subir.', ['standing calf raise']),
  ex('panturrilha-pe-halter', 'Panturrilha unilateral com halter', 'Pernas', ['halteres'], false, [12, 20], 45,
    { pant_gastro: 1.0, pant_soleo: 0.45 },
    'Feito em degrau para amplitude completa.', ['single leg calf raise']),
  ex('panturrilha-sentado-halter', 'Panturrilha sentada (joelho 90°)', 'Pernas', ['halteres', 'banco'], false, [15, 22], 45,
    { pant_soleo: 1.0, pant_gastro: 0.35 },
    'Apoie os halteres sobre os joelhos para isolar o sóleo.', ['seated calf raise']),

  // ---------- Core ----------
  ex('elevacao-pernas-barra', 'Elevação de pernas na barra fixa', 'Core', ['barra_fixa'], false, [10, 16], 60,
    { reto_abd: 1.0, obliquos: 0.55, antebraco: 0.4, quad_reto: 0.35 },
    'Enrole a pelve para cima; evite balançar o corpo.', ['hanging leg raise']),
  ex('prancha-abdominal', 'Prancha abdominal (em segundos = reps)', 'Core', ['peso_corporal'], false, [40, 90], 60,
    { reto_abd: 0.85, obliquos: 0.6, eretores: 0.35 },
    'Registre os segundos no campo reps; glúteos contraídos.', ['plank']),
  ex('prancha-lateral', 'Prancha lateral (seg/lado)', 'Core', ['peso_corporal'], false, [30, 60], 45,
    { obliquos: 1.0, gluteo_med: 0.5, reto_abd: 0.35 },
    'Quadril alto e corpo alinhado.', ['side plank']),
  ex('abdominal-remador', 'Abdominal no chão / banco', 'Core', ['peso_corporal'], false, [15, 25], 45,
    { reto_abd: 1.0, obliquos: 0.35 },
    'Expire forte na contração máxima.', ['crunch', 'sit up']),
  ex('russian-twist-halter', 'Giro russo com halter', 'Core', ['halteres'], false, [14, 24], 45,
    { obliquos: 1.0, reto_abd: 0.6 },
    'Gire o tórax inteiro, não apenas os braços.', ['russian twist']),
  ex('farmers-walk', 'Caminhada do fazendeiro (passos/m)', 'Core', ['halteres'], true, [30, 60], 75,
    { antebraco: 1.0, trap_sup: 0.85, obliquos: 0.75, eretores: 0.6, gluteo_med: 0.5 },
    'Postura alta, ombros firmes; ótimo para pegada e core.', ['farmers walk', 'farmer carry']),
  // ---------- Academia completa (Máquinas, Polias/Cabos e Smith) ----------
  ex('puxada-frente-polia', 'Puxada frontal na polia', 'Costas', ['polia_cabo'], true, [8, 12], 90,
    { latissimo: 1.0, romboides: 0.5, trap_inf: 0.4, biceps_longa: 0.45, biceps_curta: 0.45, antebraco: 0.35 },
    'Puxe a barra até a parte superior do peito abrindo os cotovelos.', ['lat pulldown', 'wide grip lat pulldown']),
  ex('remada-baixa-cabo', 'Remada baixa no cabo', 'Costas', ['polia_cabo'], true, [8, 12], 90,
    { latissimo: 0.85, romboides: 0.8, trap_med: 0.7, biceps_longa: 0.4, braquial: 0.35 },
    'Coluna neutra; puxe o triângulo em direção ao umbigo fechando as escápulas.', ['seated cable row', 'cable row']),
  ex('remada-unilateral-cabo', 'Remada unilateral no cabo', 'Costas', ['polia_cabo'], true, [10, 14], 75,
    { latissimo: 0.95, romboides: 0.65, trap_med: 0.5, obliquos: 0.35, biceps_curta: 0.4 },
    'Permite grande amplitude e corrige assimetrias entre os lados.', ['one arm cable row', 'seated one arm cable row']),
  ex('crossover-polia', 'Crossover na polia', 'Peitoral', ['polia_cabo'], false, [12, 16], 60,
    { peito_med: 0.95, peito_inf: 0.7, delt_ant: 0.35 },
    'Mantenha tensão constante do início ao fim do arco.', ['cable crossover', 'cable fly']),
  ex('peck-deck', 'Peck deck (Voador)', 'Peitoral', ['maquinas'], false, [10, 15], 60,
    { peito_med: 1.0, peito_sup: 0.4, delt_ant: 0.3 },
    'Escápulas apoiadas no encosto; controle bem a abertura.', ['pec deck', 'butterfly', 'chest fly machine']),
  ex('supino-maquina', 'Supino na máquina', 'Peitoral', ['maquinas'], true, [8, 12], 90,
    { peito_med: 1.0, peito_inf: 0.5, peito_sup: 0.35, delt_ant: 0.55, triceps_lat_med: 0.5 },
    'Ajuste o banco para a pegada ficar na linha média do peitoral.', ['machine bench press', 'chest press machine']),
  ex('leg-press-45', 'Leg press 45°', 'Pernas', ['maquinas'], true, [8, 12], 120,
    { quad_vastos: 1.0, quad_reto: 0.7, gluteo_max: 0.65, adutores: 0.5 },
    'Não trave totalmente os joelhos nem tire o quadril do banco.', ['leg press']),
  ex('cadeira-extensora', 'Cadeira Extensora', 'Pernas', ['extensora_flexora'], false, [10, 15], 60,
    { quad_reto: 1.0, quad_vastos: 0.85 },
    'Segure 1 segundo no topo com os quadríceps bem contraídos.', ['leg extension', 'leg extensions']),
  ex('mesa-flexora', 'Mesa Flexora', 'Pernas', ['extensora_flexora'], false, [10, 14], 60,
    { isquiotibiais: 1.0, pant_gastro: 0.3 },
    'Mantenha o quadril pressionado contra o banco durante a flexão.', ['lying leg curl', 'lying leg curls']),
  ex('cadeira-flexora', 'Cadeira Flexora', 'Pernas', ['extensora_flexora'], false, [10, 14], 60,
    { isquiotibiais: 1.0 },
    'Excelente alongamento dos posteriores em posição sentada.', ['seated leg curl']),
  ex('cadeira-abdutora', 'Cadeira abdutora', 'Pernas', ['maquinas'], false, [12, 20], 60,
    { gluteo_med: 1.0, gluteo_max: 0.45 },
    'Abra com controle e pause um instante no ponto máximo.', ['hip abduction', 'thigh abductor']),
  ex('cadeira-adutora', 'Cadeira adutora', 'Pernas', ['maquinas'], false, [12, 18], 60,
    { adutores: 1.0 },
    'Controle a abertura sem deixar os pesos baterem.', ['hip adduction', 'thigh adductor']),
  ex('agachamento-hack', 'Agachamento hack', 'Pernas', ['maquinas'], true, [8, 12], 120,
    { quad_vastos: 1.0, quad_reto: 0.75, gluteo_max: 0.6 },
    'Lombar sempre colada no encosto; descida funda e controlada.', ['hack squat']),
  ex('agachamento-smith', 'Agachamento na máquina Smith', 'Pernas', ['smith'], true, [8, 12], 105,
    { quad_vastos: 0.95, quad_reto: 0.7, gluteo_max: 0.75, adutores: 0.45 },
    'Pés levemente à frente permitem ótima ênfase em quadríceps ou glúteos.', ['smith machine squat']),
  ex('triceps-polia-corda', 'Tríceps polia com corda', 'Braços', ['polia_cabo'], false, [10, 15], 60,
    { triceps_lat_med: 1.0, triceps_longa: 0.55 },
    'Afaste as pontas da corda no final da extensão.', ['triceps pushdown rope', 'rope pushdown']),
  ex('triceps-polia-barra', 'Tríceps polia com barra', 'Braços', ['polia_cabo'], false, [10, 14], 60,
    { triceps_lat_med: 1.0, triceps_longa: 0.4 },
    'Cotovelos colados ao tronco durante toda a execução.', ['triceps pushdown']),
  ex('rosca-polia-baixa', 'Rosca direta na polia baixa', 'Braços', ['polia_cabo'], false, [10, 15], 60,
    { biceps_curta: 0.95, biceps_longa: 0.85, braquial: 0.45, antebraco: 0.35 },
    'Tensão contínua em toda a amplitude do movimento.', ['cable curl', 'standing biceps cable curl']),
  ex('face-pull-cabo', 'Face pull no cabo', 'Ombros', ['polia_cabo'], false, [12, 20], 60,
    { delt_post: 1.0, trap_med: 0.7, romboides: 0.65, trap_inf: 0.5 },
    'Puxe em direção à testa abrindo os punhos (rotação externa).', ['face pull']),
  ex('elevacao-lateral-cabo', 'Elevação lateral no cabo', 'Ombros', ['polia_cabo'], false, [12, 18], 60,
    { delt_lat: 1.0, trap_sup: 0.3 },
    'Tensão máxima já no início do movimento.', ['cable lateral raise']),
  ex('gluteo-polia-coice', 'Coice de Glúteo na Polia', 'Pernas', ['polia_cabo'], false, [12, 16], 60,
    { gluteo_max: 1.0, gluteo_med: 0.45, isquiotibiais: 0.35 },
    'Evite arquear a lombar; foque na extensão do quadril.', ['cable glute kickback', 'one legged cable kickback']),
  ex('paralelas-peito', 'Paralelas (Ênfase Peitoral)', 'Peitoral', ['paralelas'], true, [6, 12], 120,
    { peito_inf: 1.0, peito_med: 0.7, delt_ant: 0.6, triceps_lat_med: 0.55 },
    'Incline o tronco levemente à frente e afaste os cotovelos; pode usar cinto de carga.', ['chest dip', 'weighted chest dip', 'dips']),
  ex('paralelas-triceps', 'Paralelas (Ênfase Tríceps)', 'Braços', ['paralelas'], true, [6, 12], 105,
    { triceps_lat_med: 1.0, triceps_longa: 0.65, peito_inf: 0.45, delt_ant: 0.4 },
    'Tronco mais vertical e cotovelos próximos ao corpo; ótimo com carga extra.', ['tricep dip', 'triceps dip', 'weighted dip']),
  ex('barra-fixa-peso', 'Barra Fixa com Peso', 'Costas', ['barra_fixa'], true, [6, 10], 120,
    { latissimo: 1.0, romboides: 0.6, trap_inf: 0.45, biceps_longa: 0.5, biceps_curta: 0.45, antebraco: 0.4 },
    'Use cinto de carga; puxe o peito em direção à barra sem balançar o corpo.', ['weighted pull up', 'pull up (weighted)']),
  // ---------- Expansão de Catálogo v36 ----------
  ex('puxada-triangulo-polia', 'Puxada Triângulo na Polia', 'Costas', ['polia_cabo'], true, [8, 12], 90,
    { latissimo: 1.0, romboides: 0.55, braquial: 0.5, biceps_longa: 0.4 },
    'Incline levemente o tronco e puxe o triângulo até o centro do peito.', ['close grip lat pulldown']),
  ex('remada-cavalinho', 'Remada Cavalinho (T-Bar)', 'Costas', ['barra_olimpica'], true, [6, 10], 120,
    { trap_med: 0.9, romboides: 0.9, latissimo: 0.85, eretores: 0.55, delt_post: 0.45 },
    'Mantenha o peito erguido e puxe próximo ao baixo abdômen.', ['t-bar row', 't bar row']),
  ex('panturrilha-leg-press', 'Panturrilha no Leg Press', 'Pernas', ['maquinas'], false, [12, 20], 60,
    { pant_gastro: 1.0, pant_soleo: 0.6 },
    'Amplitude máxima no alongamento e pausa de 1 segundo em cima.', ['calf press']),
  ex('rosca-scott-barra', 'Rosca Scott com Barra', 'Braços', ['barra_olimpica', 'banco'], false, [8, 12], 75,
    { biceps_curta: 1.0, braquial: 0.7, biceps_longa: 0.45 },
    'Evite hiperestender os cotovelos na descida; controle a excêntrica.', ['preacher curl']),
  ex('triceps-frances-polia-corda', 'Tríceps Francês na Polia (Corda)', 'Braços', ['polia_cabo'], false, [10, 14], 75,
    { triceps_longa: 1.0, triceps_lat_med: 0.65 },
    'Máximo alongamento da cabeça longa do tríceps acima da cabeça.', ['overhead cable tricep extension']),
  ex('abdominal-polia-cabo', 'Abdominal na Polia (Cabo)', 'Core', ['polia_cabo'], false, [12, 20], 60,
    { reto_abd: 1.0, obliquos: 0.4 },
    'Ajoelhado, flexione a coluna trazendo as costelas ao quadril sem puxar com os braços.', ['cable crunch']),
  ex('abdominal-infra-invertido', 'Abdominal Infra (Invertido)', 'Core', ['peso_corporal'], false, [12, 20], 45,
    { reto_abd: 1.0, obliquos: 0.35 },
    'Retire o quadril levemente do chão controlando a volta.', ['reverse crunch']),
  ex('elevacao-lateral-sentado', 'Elevação Lateral Sentado com Halteres', 'Ombros', ['halteres', 'banco'], false, [12, 18], 60,
    { delt_lat: 1.0, trap_sup: 0.25 },
    'Sentado reduz o impulso do tronco e isola mais o deltoide lateral.', ['seated lateral raise']),
  ex('passada-caminhando-barra', 'Passada Caminhando com Barra', 'Pernas', ['barra_olimpica'], true, [8, 12], 120,
    { quad_vastos: 0.9, gluteo_max: 0.85, quad_reto: 0.7, adutores: 0.5, gluteo_med: 0.5 },
    'Passos firmes mantendo tronco ereto e joelho alinhado.', ['walking lunge', 'barbell walking lunge']),
  ex('encolhimento-cabo', 'Encolhimento no Cabo', 'Costas', ['polia_cabo'], false, [12, 18], 60,
    { trap_sup: 1.0, antebraco: 0.35 },
    'Eleve os ombros em direção às orelhas com pausa no topo.', ['cable shrug']),
  ex('stiff-halteres', 'Stiff com Halteres', 'Pernas', ['halteres'], true, [8, 12], 90,
    { isquiotibiais: 1.0, gluteo_max: 0.75, eretores: 0.6 },
    'Halteres colados às coxas e joelhos levemente destravados.', ['dumbbell stiff leg deadlift']),
  ex('crucifixo-inverso-polia', 'Crucifixo Inverso na Polia', 'Ombros', ['polia_cabo'], false, [12, 18], 60,
    { delt_post: 1.0, romboides: 0.6, trap_med: 0.5 },
    'Tensão constante no deltoide posterior em toda a abertura.', ['cable rear delt fly']),
];

export const EXERCICIO_POR_ID = Object.fromEntries(EXERCICIOS.map((e) => [e.id, e]));

export const METAS_VOLUME_PRESETS = {
  superior: {
    id: 'superior',
    nome: 'Foco Superior (Braços, Ombros, Peito, Costas)',
    metas: { Peitoral: 14, Costas: 16, Ombros: 16, Braços: 14, Pernas: 10, Core: 8 },
  },
  inferior: {
    id: 'inferior',
    nome: 'Foco Inferiores (Pernas e Glúteos)',
    metas: { Peitoral: 8, Costas: 10, Ombros: 10, Braços: 8, Pernas: 18, Core: 8 },
  },
  equilibrado: {
    id: 'equilibrado',
    nome: 'Equilibrado (Corpo Todo)',
    metas: { Peitoral: 12, Costas: 14, Ombros: 12, Braços: 10, Pernas: 14, Core: 8 },
  },
};

export const ROTINAS_PADRAO_INFERIOR = [
  {
    id: 'inf-perna-anterior',
    nome: 'Perna Anterior (Quadríceps)',
    descricao: 'Foco em quadríceps, adutores e panturrilha.',
    exercicios: [
      { id: 'agachamento-livre', series: 4, faixaReps: [6, 10] },
      { id: 'leg-press-45', series: 3, faixaReps: [10, 12] },
      { id: 'cadeira-extensora', series: 3, faixaReps: [12, 15] },
      { id: 'afundo-halter', series: 3, faixaReps: [10, 12] },
      { id: 'panturrilha-pe-halter', series: 4, faixaReps: [12, 20] },
    ],
  },
  {
    id: 'inf-perna-posterior',
    nome: 'Perna Posterior e Glúteos',
    descricao: 'Foco em posteriores, glúteo máximo/médio e core.',
    exercicios: [
      { id: 'elevacao-pelvica-barra', series: 4, faixaReps: [8, 12] },
      { id: 'levantamento-terra-romeno', series: 4, faixaReps: [8, 10] },
      { id: 'mesa-flexora', series: 3, faixaReps: [10, 14] },
      { id: 'cadeira-abdutora', series: 3, faixaReps: [15, 20] },
      { id: 'gluteo-polia-coice', series: 3, faixaReps: [12, 16] },
    ],
  },
  {
    id: 'inf-costas-biceps',
    nome: 'Costas e Bíceps',
    descricao: 'Puxadas, remadas e bíceps.',
    exercicios: [
      { id: 'puxada-frente-polia', series: 3, faixaReps: [8, 12] },
      { id: 'remada-baixa-cabo', series: 3, faixaReps: [10, 12] },
      { id: 'face-pull-cabo', series: 3, faixaReps: [12, 18] },
      { id: 'rosca-alternada-halter', series: 3, faixaReps: [10, 14] },
    ],
  },
  {
    id: 'inf-peito-ombro-triceps',
    nome: 'Peito, Ombro e Tríceps',
    descricao: 'Empurrar equilibrado para superiores.',
    exercicios: [
      { id: 'supino-inclinado-halter', series: 3, faixaReps: [8, 12] },
      { id: 'desenvolvimento-halter', series: 3, faixaReps: [8, 12] },
      { id: 'elevacao-lateral-halter', series: 3, faixaReps: [12, 18] },
      { id: 'triceps-polia-corda', series: 3, faixaReps: [12, 15] },
    ],
  },
];

export const ROTINAS_PADRAO = [
  {
    id: 'casa-costas-biceps',
    nome: 'Costas e Bíceps',
    descricao: 'Barra fixa com peso, remada curvada, polia e bíceps.',
    exercicios: [
      { id: 'barra-fixa-peso', series: 3, faixaReps: [6, 10] },
      { id: 'remada-curvada-barra', series: 3, faixaReps: [6, 10] },
      { id: 'remada-unilateral-cabo', series: 3, faixaReps: [8, 12] },
      { id: 'puxada-frente-polia', series: 3, faixaReps: [8, 12] },
      { id: 'rosca-direta-barra', series: 3, faixaReps: [6, 10] },
      { id: 'rosca-martelo', series: 3, faixaReps: [8, 12] },
    ],
  },
  {
    id: 'casa-peito-triceps',
    nome: 'Peito e Tríceps',
    descricao: 'Supino reto/inclinado, paralelas com peso e tríceps.',
    exercicios: [
      { id: 'supino-reto-barra', series: 3, faixaReps: [6, 10] },
      { id: 'supino-inclinado-halter', series: 3, faixaReps: [6, 10] },
      { id: 'paralelas-peito', series: 3, faixaReps: [6, 10] },
      { id: 'crossover-polia', series: 3, faixaReps: [10, 15] },
      { id: 'triceps-polia-corda', series: 3, faixaReps: [10, 14] },
      { id: 'triceps-frances-polia-corda', series: 3, faixaReps: [10, 14] },
    ],
  },
  {
    id: 'casa-perna',
    nome: 'Perna',
    descricao: 'Agachamento livre, terra romeno, extensora, flexora e panturrilha.',
    exercicios: [
      { id: 'agachamento-livre', series: 3, faixaReps: [6, 10] },
      { id: 'levantamento-terra-romeno', series: 3, faixaReps: [6, 10] },
      { id: 'cadeira-extensora', series: 3, faixaReps: [10, 15] },
      { id: 'mesa-flexora', series: 3, faixaReps: [10, 14] },
      { id: 'panturrilha-pe-barra', series: 4, faixaReps: [12, 20] },
    ],
  },
  {
    id: 'casa-ombro-bracos',
    nome: 'Ombro, Bíceps e Tríceps',
    descricao: 'Foco em deltoides, braços completos e abdômen.',
    exercicios: [
      { id: 'desenvolvimento-halter', series: 3, faixaReps: [6, 10] },
      { id: 'elevacao-lateral-cabo', series: 4, faixaReps: [12, 18] },
      { id: 'face-pull-cabo', series: 3, faixaReps: [12, 18] },
      { id: 'rosca-inclinada-halter', series: 3, faixaReps: [8, 12] },
      { id: 'rosca-polia-baixa', series: 3, faixaReps: [10, 14] },
      { id: 'paralelas-triceps', series: 3, faixaReps: [6, 10] },
      { id: 'elevacao-pernas-barra', series: 3, faixaReps: [10, 15] },
    ],
  },
];

export const MODELOS_ROTINA_MODALIDADE = {
  academia_completa: [
    {
      id: 'academia-inferiores',
      nome: 'Inferiores & Glúteo (Academia)',
      descricao: 'Ênfase em quadríceps, posteriores e glúteos com máquinas e polias.',
      exercicios: [
        { id: 'leg-press-45', series: 4, faixaReps: [8, 12] },
        { id: 'cadeira-extensora', series: 3, faixaReps: [12, 15] },
        { id: 'mesa-flexora', series: 3, faixaReps: [10, 14] },
        { id: 'elevacao-pelvica-barra', series: 4, faixaReps: [8, 12] },
        { id: 'cadeira-abdutora', series: 3, faixaReps: [15, 20] },
        { id: 'gluteo-polia-coice', series: 3, faixaReps: [12, 16] },
      ],
    },
    {
      id: 'academia-superiores',
      nome: 'Superiores (Academia)',
      descricao: 'Costas, peitoral, ombros e braços com polias e máquinas.',
      exercicios: [
        { id: 'puxada-frente-polia', series: 4, faixaReps: [8, 12] },
        { id: 'remada-baixa-cabo', series: 3, faixaReps: [10, 12] },
        { id: 'supino-maquina', series: 3, faixaReps: [8, 12] },
        { id: 'peck-deck', series: 3, faixaReps: [12, 15] },
        { id: 'elevacao-lateral-cabo', series: 3, faixaReps: [12, 18] },
        { id: 'triceps-polia-corda', series: 3, faixaReps: [12, 15] },
      ],
    },
  ],
  halteres_corpo: [
    {
      id: 'halteres-full-a',
      nome: 'Full Body A (Halteres + Corpo)',
      descricao: 'Treino completo com 1 ou 2 halteres e peso corporal.',
      exercicios: [
        { id: 'agachamento-goblet', series: 4, faixaReps: [10, 15] },
        { id: 'flexao-braco', series: 3, faixaReps: [10, 18] },
        { id: 'remada-unilateral-halter', series: 3, faixaReps: [10, 14] },
        { id: 'desenvolvimento-halter', series: 3, faixaReps: [10, 14] },
        { id: 'rosca-alternada-halter', series: 3, faixaReps: [10, 14] },
        { id: 'prancha-abdominal', series: 3, faixaReps: [40, 60] },
      ],
    },
    {
      id: 'halteres-full-b',
      nome: 'Full Body B (Halteres + Corpo)',
      descricao: 'Ênfase em cadeia posterior, ombros e core.',
      exercicios: [
        { id: 'stiff-unilateral-halter', series: 4, faixaReps: [10, 12] },
        { id: 'afundo-halter', series: 3, faixaReps: [10, 12] },
        { id: 'elevacao-lateral-halter', series: 3, faixaReps: [12, 18] },
        { id: 'triceps-frances-halter', series: 3, faixaReps: [10, 14] },
        { id: 'panturrilha-pe-halter', series: 4, faixaReps: [15, 22] },
        { id: 'russian-twist-halter', series: 3, faixaReps: [16, 24] },
      ],
    },
  ],
};

/** Limpa acentos corrompidos/CJK/mojibake comuns em nomes importados do Hevy ou RepCount. */
export function limparNomeExercicio(str) {
  return String(str || '')
    .replace(/\u00C3\u00A1/g, 'á').replace(/\u00C3\u00A0/g, 'à').replace(/\u00C3\u00A2/g, 'â').replace(/\u00C3\u00A3/g, 'ã')
    .replace(/\u00C3\u00A9/g, 'é').replace(/\u00C3\u00AA/g, 'ê').replace(/\u00C3\u00AD/g, 'í').replace(/\u00C3\u00B3/g, 'ó')
    .replace(/\u00C3\u00B4/g, 'ô').replace(/\u00C3\u00B5/g, 'õ').replace(/\u00C3\u00BA/g, 'ú').replace(/\u00C3\u00A7/g, 'ç')
    .replace(/\u00C3\u0081/g, 'Á').replace(/\u00C3\u0089/g, 'É').replace(/\u00C3\u008D/g, 'Í').replace(/\u00C3\u0093/g, 'Ó')
    .replace(/\u00C3\u009A/g, 'Ú').replace(/\u00C3\u0087/g, 'Ç')
    .replace(/B[\uFFFD\u4E00-\u9FFF?]+ceps/gi, 'Bíceps')
    .replace(/Tr[\uFFFD\u4E00-\u9FFF?]+ceps/gi, 'Tríceps')
    .replace(/Gl[\uFFFD\u4E00-\u9FFF?]+teo/gi, 'Glúteo')
    .replace(/M[\uFFFD\u4E00-\u9FFF?]+quina/gi, 'Máquina')
    .replace(/M[\uFFFD\u4E00-\u9FFF?]+sculo/gi, 'Músculo')
    .replace(/M[\uFFFD\u4E00-\u9FFF?]+dio/gi, 'Médio')
    .replace(/S[\uFFFD\u4E00-\u9FFF?]+rie/gi, 'Série')
    .replace(/Franc[\uFFFD\u4E00-\u9FFF?]+s/gi, 'Francês')
    .replace(/P[\uFFFD\u4E00-\u9FFF?]+lvica/gi, 'Pélvica')
    .replace(/Abd[\uFFFD\u4E00-\u9FFF?]+men/gi, 'Abdômen')
    .replace(/Eleva[\uFFFD\u4E00-\u9FFF?]+a?o/gi, 'Elevação')
    .replace(/Flex[\uFFFD\u4E00-\u9FFF?]+o/gi, 'Flexão')
    .replace(/Extens[\uFFFD\u4E00-\u9FFF?]+o/gi, 'Extensão')
    .replace(/Adu[\uFFFD\u4E00-\u9FFF?]+o/gi, 'Adução')
    .replace(/Abdu[\uFFFD\u4E00-\u9FFF?]+o/gi, 'Abdução')
    .replace(/Repeti[\uFFFD\u4E00-\u9FFF?]+(?:o|es)/gi, (m) => (m.endsWith('es') ? 'Repetições' : 'Repetição'))
    .replace(/\uFFFD/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const normBuscaEx = (s) => limparNomeExercicio(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Infere equipamentos exigidos pelo nome do exercício (impede polia/máquina/barra vazarem no modo só halteres). */
export function inferirEquipamentosDoNome(nome) {
  const n = normBuscaEx(nome);
  if (!n) return [];
  const eq = new Set();
  if (/\b(polia|cabo|cable|crossover|cross over|pulldown|puxada|face pull|triceps corda|corda na polia|corda)\b/.test(n) && !/\bpular corda\b/.test(n)) {
    eq.add('polia_cabo');
  }
  if (/\bbarra fixa\b|\bpull ?up\b|\bchin ?up\b/.test(n)) eq.add('barra_fixa');
  if (/\bparalela|mergulho em paralela|dips?\b/.test(n) && !/\bbanco\b/.test(n)) eq.add('paralelas');
  if (/\b(extensora|flexora|cadeira extensora|cadeira flexora|mesa flexora)\b/.test(n)) eq.add('extensora_flexora');
  if (/\bsmith\b/.test(n)) eq.add('smith');
  if (/\b(maquina|machine|leg press|hack squat|hack|peck deck|voador|articulad|abdutora|adutora|graviton|chest press|seated row)\b/.test(n) && !/\bbanco\b|\bpeso corporal\b/.test(n)) {
    eq.add('maquinas');
  }
  if (/\b(halter|halteres|dumbbell|db)\b/.test(n)) eq.add('halteres');
  if (/\b(barra olimpica|barra|barbell|levantamento terra|stiff com barra|ohp|clean|snatch|jerk|pendlay|yates|bom dia|rack pull)\b/.test(n)
    && !/\bbarra fixa\b|\bpolia\b|\bcabo\b|\bhalter\b|\bpeso corporal\b/.test(n)) {
    eq.add('barra_olimpica');
  }
  if (/\bbanco\b/.test(n) && !/\bpeso corporal\b|\bflexao de braco\b/.test(n) && eq.size === 0) eq.add('banco');
  return [...eq];
}

/** Infere categoria e sub-músculos válidos a partir do nome quando o exercício não tem mapa muscular completo. */
export function inferirMusculosDoNome(nome) {
  const n = normBuscaEx(nome);
  if (/supino inclin/.test(n)) return { categoria: 'Peitoral', submusculos: { peito_sup: 1.0, delt_ant: 0.6, triceps_lat_med: 0.5 } };
  if (/supino|crucifixo|peck deck|voador|crossover|flexao de braco|peito|chest/.test(n)) return { categoria: 'Peitoral', submusculos: { peito_med: 1.0, peito_sup: 0.5, triceps_lat_med: 0.4 } };
  if (/elevacao lateral|lateral raise/.test(n)) return { categoria: 'Ombros', submusculos: { delt_lat: 1.0, trap_sup: 0.3 } };
  if (/face pull|crucifixo inverso|posterior de ombro|rear delt|elevacao posterior/.test(n)) return { categoria: 'Ombros', submusculos: { delt_post: 1.0, romboides: 0.5, trap_med: 0.4 } };
  if (/desenvolvimento|militar|arnold|ohp|elevacao frontal|ombro|shoulder/.test(n)) return { categoria: 'Ombros', submusculos: { delt_ant: 1.0, delt_lat: 0.6, triceps_lat_med: 0.4 } };
  if (/barra fixa|puxada|pulldown|pullover/.test(n)) return { categoria: 'Costas', submusculos: { latissimo: 1.0, biceps_longa: 0.5, romboides: 0.4 } };
  if (/remada|serrote|row/.test(n)) return { categoria: 'Costas', submusculos: { latissimo: 0.9, romboides: 0.8, trap_med: 0.7, biceps_longa: 0.4 } };
  if (/encolhimento|shrug|trapezio/.test(n)) return { categoria: 'Costas', submusculos: { trap_sup: 1.0, trap_med: 0.4 } };
  if (/hiperextensao|lombar|bom dia|good morning/.test(n)) return { categoria: 'Costas', submusculos: { eretores: 1.0, gluteo_max: 0.5 } };
  if (/triceps|testa|frances|coice|mergulho|paralela|skull|pushdown|kickback/.test(n)) return { categoria: 'Braços', submusculos: { triceps_lat_med: 1.0, triceps_longa: 0.8 } };
  if (/biceps|rosca|curl/.test(n)) return { categoria: 'Braços', submusculos: { biceps_longa: 0.9, biceps_curta: 0.8, braquial: 0.6 } };
  if (/antebraco|punho|wrist|farmer/.test(n)) return { categoria: 'Braços', submusculos: { antebraco: 1.0 } };
  if (/panturrilha|gemeos|soleo|calf/.test(n)) return { categoria: 'Pernas', submusculos: { pant_gastro: 1.0, pant_soleo: 0.6 } };
  if (/stiff|rdl|mesa flexora|cadeira flexora|flexora|posterior|nordic|hamstring/.test(n)) return { categoria: 'Pernas', submusculos: { isquiotibiais: 1.0, gluteo_max: 0.7, eretores: 0.4 } };
  if (/elevacao pelvica|hip thrust|gluteo|abdutora|abducao|coice no cabo/.test(n)) return { categoria: 'Pernas', submusculos: { gluteo_max: 1.0, gluteo_med: 0.7 } };
  if (/adutora|aducao/.test(n)) return { categoria: 'Pernas', submusculos: { adutores: 1.0 } };
  if (/agachamento|leg press|extensora|bulgaro|afundo|passada|avan|hack|squat|lunge/.test(n)) return { categoria: 'Pernas', submusculos: { quad_vastos: 1.0, quad_reto: 0.7, gluteo_max: 0.6 } };
  if (/terra|deadlift|clean|snatch|jerk|arranco|arremesso|thruster/.test(n)) return { categoria: 'LPO', submusculos: { gluteo_max: 0.9, isquiotibiais: 0.8, eretores: 0.8, quad_vastos: 0.6 } };
  if (/obliquo|russian twist|lenhador|woodchop|prancha lateral/.test(n)) return { categoria: 'Core', submusculos: { obliquos: 1.0, reto_abd: 0.6 } };
  if (/abdominal|abdomen|prancha|crunch|infra|supra|roda/.test(n)) return { categoria: 'Core', submusculos: { reto_abd: 1.0, obliquos: 0.4 } };
  return { categoria: 'Core', submusculos: { reto_abd: 0.8 } };
}

/** Auto-cura qualquer exercício (base, customizado ou RepCount): nome limpo, equipamentos e músculos válidos. */
export function enriquecerExercicio(ex) {
  if (!ex) return ex;
  const nome = formatarNomeExercicio(limparNomeExercicio(ex.nome || ex.id || 'Exercício'));
  const eqDecl = Array.isArray(ex.equipamentos) ? ex.equipamentos.filter(Boolean) : [];
  const eqInf = inferirEquipamentosDoNome(nome);
  const eqSet = new Set([...eqDecl, ...eqInf]);
  // Se o nome indica polia/máquina/barra/halteres, remove o fallback genérico 'peso_corporal' quando ele era o único
  if (eqInf.length && eqDecl.length === 1 && eqDecl[0] === 'peso_corporal') eqSet.delete('peso_corporal');
  const equipamentos = eqSet.size ? [...eqSet] : ['peso_corporal'];
  const temSub = ex.submusculos && Object.keys(ex.submusculos).some((k) => SUBMUSCULO_POR_ID[k]);
  const inf = !temSub || !ex.categoria || ex.categoria === 'Geral' ? inferirMusculosDoNome(nome) : null;
  return {
    ...ex,
    nome,
    categoria: !ex.categoria || ex.categoria === 'Geral' ? (inf?.categoria || 'Core') : ex.categoria,
    equipamentos,
    submusculos: temSub ? ex.submusculos : (inf?.submusculos || { reto_abd: 0.8 }),
  };
}

/** Junta catálogo base + exercícios personalizados criados pelo usuário (todos auto-curados). */
export function montarCatalogo(custom = []) {
  const customLimpos = (Array.isArray(custom) ? custom : []).map(enriquecerExercicio);
  return [...EXERCICIOS, ...customLimpos];
}

let extrasCache = null;
let promExtras = null;

/** Carrega sob demanda os ~264 exercícios extras verificados do RepCount (sem pesar a abertura do app). */
export async function carregarExtrasRepcount() {
  if (extrasCache) return extrasCache;
  if (promExtras) return promExtras;
  promExtras = fetch('./exercicios-repcount.json')
    .then((r) => (r.ok ? r.json() : []))
    .then((lista) => {
      extrasCache = (Array.isArray(lista) ? lista : []).map((x) => {
        const subRaw = x.m && SUBMUSCULO_POR_ID[x.m] ? { [x.m]: 1.0 } : {};
        return enriquecerExercicio({
          id: x.id,
          nome: x.n,
          categoria: x.c || 'Geral',
          equipamentos: Array.isArray(x.e) && x.e.length ? x.e : ['peso_corporal'],
          composto: /agachamento|supino|remada|terra|desenvolvimento|puxada|barra fixa/i.test(x.n || ''),
          faixaReps: [8, 12],
          descansoS: 120,
          submusculos: subRaw,
          repcountSlug: x.s,
          temVideo: !!x.v,
          extra: true,
        });
      });
      return extrasCache;
    })
    .catch(() => { extrasCache = []; return extrasCache; })
    .finally(() => { promExtras = null; });
  return promExtras;
}

export function buscarExercicio(id, catalogo = EXERCICIOS) {
  return catalogo.find((e) => e.id === id) || null;
}

export function compativelComEquipamentos(exercicio, equipamentosUsuario, opts = {}) {
  const eqInf = inferirEquipamentosDoNome(exercicio?.nome || '');
  const eqDecl = Array.isArray(exercicio?.equipamentos) ? exercicio.equipamentos.filter(Boolean) : [];
  const necessarios = new Set([...eqDecl, ...eqInf]);
  if (eqInf.length && eqDecl.length === 1 && eqDecl[0] === 'peso_corporal') necessarios.delete('peso_corporal');
  if (equipamentosUsuario?.length) {
    const set = new Set(equipamentosUsuario);
    for (const eq of necessarios) {
      if (!set.has(eq)) return false;
    }
  }
  if (opts?.qtdHalteres === 1 && necessarios.has('halteres') && EXIGEM_DOIS_HALTERES.has(exercicio?.id)) {
    return false;
  }
  return true;
}
