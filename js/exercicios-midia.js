// exercicios-midia.js — fotos demonstrativas em 2 quadros (0.jpg/1.jpg, domínio público free-exercise-db via jsDelivr)
// e instruções passo a passo em português para todos os 95 exercícios do catálogo.

const BASE_CDN = 'https://cdn.jsdelivr.net/gh/yuhonas/free-exercise-db@main/exercises';

export const MIDIA_EXERCICIOS = {
  // Peitoral
  'supino-reto-barra': 'Barbell_Bench_Press_-_Medium_Grip',
  'supino-inclinado-barra': 'Barbell_Incline_Bench_Press_-_Medium_Grip',
  'supino-declinado-barra': 'Decline_Barbell_Bench_Press',
  'supino-pegada-fechada': 'Close-Grip_Barbell_Bench_Press',
  'supino-reto-halter': 'Dumbbell_Bench_Press',
  'supino-inclinado-halter': 'Incline_Dumbbell_Press',
  'supino-declinado-halter': 'Decline_Dumbbell_Bench_Press',
  'crucifixo-reto-halter': 'Dumbbell_Flyes',
  'crucifixo-inclinado-halter': 'Incline_Dumbbell_Flyes',
  'pullover-halter': 'Straight-Arm_Dumbbell_Pullover',
  'flexao-braco': 'Pushups',
  'flexao-inclinada-pes': 'Decline_Push-Up',
  'flexao-inclinada-maos': 'Incline_Push-Up',
  'supino-chao-barra': 'Floor_Press',
  'supino-chao-halter': 'Dumbbell_Floor_Press',
  // LPO
  'arranco-completo': 'Power_Snatch',
  'power-snatch': 'Power_Snatch',
  'hang-power-snatch': 'Hang_Snatch',
  'arremesso-clean-jerk': 'Clean_and_Jerk',
  'power-clean': 'Clean',
  'hang-clean': 'Hang_Clean',
  'clean-pull': 'Clean_Pull',
  'snatch-pull': 'Snatch_Pull',
  'push-press': 'Push_Press',
  'split-jerk': 'Split_Jerk',
  'overhead-squat': 'Overhead_Squat',
  // Costas
  'barra-fixa-pronada': 'Pullups',
  'barra-fixa-supinada': 'Chin-Up',
  'barra-fixa-neutra': 'Chin-Up',
  'remada-curvada-barra': 'Bent_Over_Barbell_Row',
  'remada-pendlay': 'Bent_Over_Barbell_Row',
  'remada-yates': 'Bent_Over_Barbell_Row',
  'remada-unilateral-halter': 'One-Arm_Dumbbell_Row',
  'remada-apoiada-halter': 'Dumbbell_Incline_Row',
  'remada-curvada-halter': 'Bent_Over_Two-Dumbbell_Row',
  'encolhimento-barra': 'Barbell_Shrug',
  'encolhimento-halter': 'Dumbbell_Shrug',
  'crucifixo-inverso-banco': 'Bent_Over_Dumbbell_Rear_Delt_Raise_With_Head_On_Bench',
  'levantamento-terra': 'Barbell_Deadlift',
  'levantamento-terra-sumo': 'Sumo_Deadlift',
  'levantamento-terra-romeno': 'Romanian_Deadlift',
  'rdl-halter': 'Stiff-Legged_Dumbbell_Deadlift',
  'bom-dia-barra': 'Good_Morning',
  'rack-pull': 'Rack_Pulls',
  // Ombros
  'desenvolvimento-barra': 'Standing_Military_Press',
  'desenvolvimento-halter': 'Dumbbell_Shoulder_Press',
  'desenvolvimento-arnold': 'Arnold_Dumbbell_Press',
  'elevacao-lateral-halter': 'Side_Lateral_Raise',
  'elevacao-lateral-inclinada': 'One-Arm_Incline_Lateral_Raise',
  'elevacao-frontal-halter': 'Front_Dumbbell_Raise',
  'crucifixo-inverso-halter': 'Reverse_Flyes',
  'crucifixo-inverso-peito-apoiado': 'Seated_Bent-Over_Rear_Delt_Raise',
  'remada-alta-halter': 'Standing_Dumbbell_Upright_Row',
  'remada-alta-barra': 'Upright_Barbell_Row',
  // Braços
  'rosca-direta-barra': 'Barbell_Curl',
  'rosca-alternada-halter': 'Dumbbell_Alternate_Bicep_Curl',
  'rosca-inclinada-halter': 'Incline_Dumbbell_Curl',
  'rosca-spider-halter': 'Spider_Curl',
  'rosca-martelo': 'Hammer_Curls',
  'rosca-inversa-barra': 'Reverse_Barbell_Curl',
  'rosca-concentrada': 'Concentration_Curls',
  'rosca-punho-halter': 'Palms-Up_Dumbbell_Wrist_Curl_Over_A_Bench',
  'triceps-testa-barra': 'EZ-Bar_Skullcrusher',
  'triceps-testa-halter': 'Lying_Dumbbell_Tricep_Extension',
  'triceps-frances-halter': 'Standing_Dumbbell_Triceps_Extension',
  'triceps-coice-halter': 'Tricep_Dumbbell_Kickback',
  'mergulho-banco': 'Bench_Dips',
  'flexao-diamante': 'Close-Grip_Push-Up_off_of_a_Dumbbell',
  // Pernas
  'agachamento-livre': 'Barbell_Squat',
  'agachamento-frontal': 'Front_Barbell_Squat',
  'agachamento-pausa': 'Barbell_Squat',
  'agachamento-goblet': 'Goblet_Squat',
  'agachamento-bulgaro-halter': 'Split_Squat_with_Dumbbells',
  'afundo-barra': 'Barbell_Lunge',
  'afundo-halter': 'Dumbbell_Lunges',
  'step-up-halter': 'Dumbbell_Step_Ups',
  'stiff-barra': 'Stiff-Legged_Barbell_Deadlift',
  'elevacao-pelvica-barra': 'Barbell_Hip_Thrust',
  'ponte-gluteo-unilateral': 'Single_Leg_Glute_Bridge',
  'abducao-quadril-lateral': 'Side_Leg_Raises',
  'panturrilha-pe-barra': 'Standing_Barbell_Calf_Raise',
  'panturrilha-sentado-halter': 'Dumbbell_Seated_One-Leg_Calf_Raise',
  // Core & Carregamento
  'elevacao-pernas-barra': 'Hanging_Leg_Raise',
  'prancha-abdominal': 'Plank',
  'prancha-lateral': 'Side_Bridge',
  'abdominal-remador': 'Sit-Up',
  'russian-twist-halter': 'Russian_Twist',
  'farmers-walk': 'Farmers_Walk',
  // Academia completa (Máquinas, Polias/Cabos e Smith)
  'puxada-frente-polia': 'Wide-Grip_Lat_Pulldown',
  'remada-baixa-cabo': 'Seated_Cable_Rows',
  'remada-unilateral-cabo': 'Seated_One-arm_Cable_Pulley_Rows',
  'crossover-polia': 'Cable_Crossover',
  'peck-deck': 'Butterfly',
  'supino-maquina': 'Machine_Bench_Press',
  'leg-press-45': 'Leg_Press',
  'cadeira-extensora': 'Leg_Extensions',
  'mesa-flexora': 'Lying_Leg_Curls',
  'cadeira-flexora': 'Seated_Leg_Curl',
  'cadeira-abdutora': 'Thigh_Abductor',
  'cadeira-adutora': 'Thigh_Adductor',
  'agachamento-hack': 'Hack_Squat',
  'agachamento-smith': 'Smith_Machine_Squat',
  'triceps-polia-corda': 'Triceps_Pushdown_-_Rope_Attachment',
  'triceps-polia-barra': 'Triceps_Pushdown',
  'rosca-polia-baixa': 'Standing_Biceps_Cable_Curl',
  'face-pull-cabo': 'Face_Pull',
  'elevacao-lateral-cabo': 'Cable_Seated_Lateral_Raise',
  'gluteo-polia-coice': 'One-Legged_Cable_Kickback',
  'paralelas-peito': 'Dips_-_Chest_Version',
  'paralelas-triceps': 'Dips_-_Triceps_Version',
  'barra-fixa-peso': 'Pullups',
  'puxada-triangulo-polia': 'Close-Grip_Front_Lat_Pulldown',
  'remada-cavalinho': 'T-Bar_Row_with_Handle',
  'panturrilha-leg-press': 'Calf_Press_On_The_Leg_Press_Machine',
  'rosca-scott-barra': 'Preacher_Curl',
  'triceps-frances-polia-corda': 'Triceps_Overhead_Extension_with_Rope',
  'abdominal-polia-cabo': 'Cable_Crunch',
  'abdominal-infra-invertido': 'Reverse_Crunch',
  'elevacao-lateral-sentado': 'Seated_Side_Lateral_Raise',
  'passada-caminhando-barra': 'Barbell_Walking_Lunge',
  'encolhimento-cabo': 'Cable_Shrugs',
  'stiff-halteres': 'Stiff-Legged_Dumbbell_Deadlift',
  'crucifixo-inverso-polia': 'Cable_Rear_Delt_Fly',
};

const INSTRUCOES_ESPECIFICAS = {
  'barra-fixa-pronada': [
    'Segure a barra fixa com pegada pronada um pouco mais larga que os ombros.',
    'Deixe o corpo pendurado com braços estendidos, escápulas firmes e abdômen contraído.',
    'Puxe o peito em direção à barra levando os cotovelos para baixo e para trás.',
    'Expire ao passar o queixo da linha da barra e segure um instante no topo.',
    'Desça de forma lenta e controlada até a extensão completa dos braços.',
  ],
  'barra-fixa-supinada': [
    'Segure a barra com as palmas voltadas para você, na largura dos ombros.',
    'Inicie com os braços estendidos, tronco estável e pés fora do chão.',
    'Puxe até o queixo ultrapassar a barra concentrando a força em dorsais e bíceps.',
    'Desça devagar controlando o alongamento sem balançar o quadril.',
  ],
  'remada-curvada-barra': [
    'Segure a barra na largura dos ombros e incline o tronco à frente mantendo a coluna neutra.',
    'Deixe os braços pendurados com os ombros longe das orelhas e o core travado.',
    'Puxe a barra em direção ao umbigo/baixo abdômen fechando as escápulas no topo.',
    'Pause 1 segundo na contração máxima.',
    'Desça a barra com controle até alongar os dorsais sem arredondar a lombar.',
  ],
  'supino-reto-barra': [
    'Deite no banco com os pés firmes no chão, olhos sob a barra e glúteos apoiados.',
    'Retraia e abaixe as escápulas criando um arco natural e estável na lombar.',
    'Tire a barra do rack e desça de forma controlada até a linha média do peitoral.',
    'Empurre para cima e levemente para trás até estender os cotovelos sem perder a base.',
  ],
  'supino-inclinado-halter': [
    'Ajuste o banco entre 30° e 45° e apoie os halteres nas coxas antes de deitar.',
    'Posicione os cotovelos a cerca de 45° do tronco, punhos firmes e escápulas retraídas.',
    'Desça os halteres até sentir alongamento confortável no peitoral superior.',
    'Empurre de forma firme aproximando os halteres no topo sem batê-los.',
  ],
  'agachamento-livre': [
    'Apoie a barra firmemente no trapézio, pés na largura dos ombros ou um pouco além.',
    'Inspire fundo travando o abdômen (bracing) antes de iniciar a descida.',
    'Flexione quadril e joelhos juntos mantendo os joelhos alinhados com a ponta dos pés.',
    'Desça até quebrar a paralela (ou amplitude confortável sem perder a coluna neutra).',
    'Empurre o chão com o pé inteiro subindo de forma explosiva e expire no final.',
  ],
  'levantamento-terra': [
    'Posicione a barra sobre o meio dos pés e aproxime as canelas sem movê-la.',
    'Segure firme a barra, estufe o peito e trave as costas e o abdômen.',
    'Empurre o chão com as pernas mantendo a barra colada ao corpo durante toda a subida.',
    'Finalize estendendo o quadril e contraindo os glúteos sem hiperestender a lombar.',
    'Desça empurrando o quadril para trás antes de flexionar os joelhos.',
  ],
  'levantamento-terra-romeno': [
    'Retire a barra em pé, pés na largura do quadril e joelhos levemente destravados.',
    'Mantenha a barra rente às coxas e empurre o quadril para trás.',
    'Desça até sentir forte alongamento nos posteriores sem perder a coluna neutra.',
    'Retorne contraindo glúteos e posteriores até ficar ereto.',
  ],
  'desenvolvimento-barra': [
    'Segure a barra na altura das clavículas com cotovelos levemente à frente.',
    'Trave abdômen e glúteos para evitar inclinar o tronco para trás.',
    'Empurre a barra verticalmente passando perto do rosto e encaixe a cabeça sob a barra no topo.',
    'Desça com controle até a posição inicial mantendo a tensão.',
  ],
};

const RC_BASE = 'https://www.repcountapp.com';
// [slug, temVideoMp4] verificados via scripts/baixar_repcount.py
export const REPCOUNT_SLUGS = {
  'abdominal-infra-invertido': ['reverse-crunch', 1],
  'abdominal-polia-cabo': ['cable-crunch', 1],
  'abdominal-remador': ['crunch', 1],
  'abducao-quadril-lateral': ['side-lying-leg-raise', 0],
  'afundo-barra': ['barbell-lunge', 1],
  'afundo-halter': ['lunge', 1],
  'agachamento-bulgaro-barra': ['barbell-split-squat', 1],
  'agachamento-bulgaro-halter': ['bulgarian-split-squat', 0],
  'agachamento-frontal': ['front-squat', 1],
  'agachamento-goblet': ['goblet-squat', 1],
  'agachamento-hack': ['hack-squat', 1],
  'agachamento-livre': ['squat', 1],
  'agachamento-pausa': ['squat', 1],
  'agachamento-smith': ['smith-machine-squat', 1],
  'arranco-completo': ['snatch', 0],
  'barra-fixa-neutra': ['neutral-grip-pull-up', 1],
  'barra-fixa-peso': ['weighted-pull-up', 0],
  'barra-fixa-pronada': ['pull-up', 1],
  'barra-fixa-supinada': ['chin-up', 1],
  'bom-dia-barra': ['good-mornings', 1],
  'cadeira-abdutora': ['hip-abduction', 1],
  'cadeira-adutora': ['hip-adduction', 1],
  'cadeira-extensora': ['leg-extension', 1],
  'cadeira-flexora': ['seated-leg-curl', 1],
  'cossack-squat': ['lateral-lunge', 0],
  'crossover-polia': ['cable-crossover', 1],
  'crucifixo-inclinado-halter': ['incline-dumbbell-fly', 1],
  'crucifixo-inverso-halter': ['rear-delt-fly', 1],
  'crucifixo-inverso-peito-apoiado': ['rear-delt-fly', 1],
  'crucifixo-inverso-polia': ['cable-rear-delt-fly', 1],
  'crucifixo-reto-halter': ['dumbbell-fly', 1],
  'desenvolvimento-arnold': ['arnold-press', 1],
  'desenvolvimento-barra': ['overhead-press', 1],
  'desenvolvimento-halter': ['dumbbell-shoulder-press', 1],
  'elevacao-frontal-halter': ['front-raise', 1],
  'elevacao-lateral-cabo': ['cable-lateral-raise', 1],
  'elevacao-lateral-halter': ['dumbbell-lateral-raise', 1],
  'elevacao-lateral-sentado': ['seated-dumbbell-lateral-raise', 1],
  'elevacao-pelvica-barra': ['hip-thrust', 1],
  'elevacao-pernas-barra': ['hanging-leg-raise', 1],
  'encolhimento-barra': ['shrugs', 1],
  'encolhimento-cabo': ['cable-shrug', 1],
  'encolhimento-halter': ['dumbbell-shrug', 1],
  'face-pull-cabo': ['face-pulls', 0],
  'farmers-walk': ['farmers-walk', 1],
  'flexao-braco': ['push-up', 1],
  'flexao-diamante': ['diamond-push-up', 1],
  'flexao-inclinada-maos': ['incline-push-up', 1],
  'flexao-inclinada-pes': ['decline-push-up', 1],
  'flexora-halter': ['dumbbell-hamstring-curl', 0],
  'gluteo-polia-coice': ['glute-kickback', 1],
  'hang-clean': ['hang-clean', 0],
  'hang-power-snatch': ['hang-snatch', 0],
  'leg-press-45': ['leg-press', 1],
  'levantamento-terra': ['deadlift', 1],
  'levantamento-terra-romeno': ['romanian-deadlift', 1],
  'levantamento-terra-sumo': ['sumo-deadlift', 1],
  'mergulho-banco': ['bench-dip', 1],
  'mesa-flexora': ['lying-leg-curl', 1],
  'overhead-squat': ['overhead-squat', 0],
  'panturrilha-leg-press': ['calf-press', 1],
  'panturrilha-pe-halter': ['single-leg-calf-raise', 0],
  'panturrilha-sentado-halter': ['seated-dumbbell-calf-raise', 0],
  'paralelas-peito': ['chest-dip', 1],
  'paralelas-triceps': ['triceps-dip', 1],
  'peck-deck': ['machine-chest-fly', 1],
  'ponte-gluteo-unilateral': ['single-leg-glute-bridge', 0],
  'power-clean': ['power-clean', 1],
  'power-snatch': ['power-snatch', 0],
  'prancha-abdominal': ['front-plank', 1],
  'prancha-lateral': ['side-plank', 0],
  'pullover-halter': ['dumbbell-pullover', 1],
  'push-press': ['push-press', 1],
  'puxada-frente-polia': ['lat-pulldown', 1],
  'puxada-triangulo-polia': ['close-grip-pulldown', 1],
  'rack-pull': ['rack-pulls', 0],
  'rdl-halter': ['dumbbell-romanian-deadlift', 1],
  'remada-alta-barra': ['upright-row', 1],
  'remada-alta-halter': ['dumbbell-upright-row', 1],
  'remada-apoiada-halter': ['chest-supported-row', 1],
  'remada-baixa-cabo': ['seated-cable-row', 1],
  'remada-cavalinho': ['t-bar-row', 1],
  'remada-curvada-barra': ['barbell-row', 1],
  'remada-pendlay': ['pendlay-row', 0],
  'remada-unilateral-cabo': ['single-arm-cable-row', 1],
  'remada-unilateral-halter': ['dumbbell-row', 1],
  'remada-yates': ['underhand-barbell-row', 1],
  'rosca-alternada-halter': ['dumbbell-biceps-curl', 1],
  'rosca-concentrada': ['concentration-curl', 1],
  'rosca-direta-barra': ['barbell-biceps-curl', 1],
  'rosca-inclinada-halter': ['incline-dumbbell-curl', 1],
  'rosca-inversa-barra': ['reverse-curl', 1],
  'rosca-martelo': ['hammer-curl', 1],
  'rosca-polia-baixa': ['cable-curl', 1],
  'rosca-punho-halter': ['dumbbell-wrist-curl', 1],
  'rosca-scott-barra': ['preacher-curl', 1],
  'rosca-spider-halter': ['spider-curl', 1],
  'russian-twist-halter': ['russian-twist', 0],
  'sissy-squat-livre': ['sissy-squat', 0],
  'split-jerk': ['split-jerk', 0],
  'step-up-halter': ['step-ups', 0],
  'stiff-unilateral-halter': ['single-leg-rdl', 1],
  'supino-chao-halter': ['dumbbell-floor-press', 0],
  'supino-declinado-barra': ['decline-bench-press', 1],
  'supino-declinado-halter': ['decline-dumbbell-press', 1],
  'supino-inclinado-barra': ['incline-bench-press', 1],
  'supino-inclinado-halter': ['incline-dumbbell-press', 1],
  'supino-maquina': ['chest-press', 1],
  'supino-pegada-fechada': ['close-grip-bench-press', 1],
  'supino-reto-barra': ['bench-press', 1],
  'supino-reto-halter': ['dumbbell-bench-press', 1],
  'thruster-barra': ['thruster', 0],
  'triceps-coice-halter': ['tricep-kickback', 1],
  'triceps-frances-halter': ['overhead-dumbbell-triceps-extension', 1],
  'triceps-frances-polia-corda': ['overhead-cable-triceps-extension', 1],
  'triceps-polia-barra': ['triceps-pushdown', 1],
  'triceps-testa-barra': ['triceps-extension', 1],
  'triceps-testa-halter': ['dumbbell-skull-crusher', 1],
};

const normSlugKey = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const EQUIP_TAGS_MIDIA = [
  ['barra', /(^|-)barra($|-)|barbell/],
  ['halter', /halter|dumbbell/],
  ['cabo', /polia|cabo|cable|corda/],
  ['maquina', /maquina|machine|leg-press|peck-deck|hack|extensora|flexora|abdutora|adutora/],
  ['smith', /smith/],
];

function tagsEquipMidia(slug) {
  const s = new Set();
  for (const [tag, rx] of EQUIP_TAGS_MIDIA) {
    if (rx.test(slug)) s.add(tag);
  }
  return s;
}

function acharPorNome(nome) {
  const k = normSlugKey(nome);
  if (!k) return null;
  if (REPCOUNT_SLUGS[k] || MIDIA_EXERCICIOS[k]) return k;
  const tok = k.split('-').filter((w) => w.length >= 3 && !['com', 'para', 'sem', 'uma', 'por', 'dos', 'das'].includes(w));
  if (!tok.length) return null;
  const eqAlvo = tagsEquipMidia(k);
  const todasChaves = new Set([...Object.keys(REPCOUNT_SLUGS), ...Object.keys(MIDIA_EXERCICIOS)]);
  let melhor = null, melhorPts = 0;
  for (const id of todasChaves) {
    const eqId = tagsEquipMidia(id);
    // Evita casar mídia de equipamento incompatível (ex.: exercício com halter puxar foto de barra)
    if (eqAlvo.size && eqId.size && ![...eqAlvo].some((t) => eqId.has(t))) continue;
    const idTok = id.split('-');
    let pts = 0;
    for (const w of tok) {
      if (idTok.includes(w)) pts += 1.2;
      else if (w.length >= 4 && id.includes(w)) pts += 0.9;
    }
    if (eqAlvo.size && eqId.size && [...eqAlvo].some((t) => eqId.has(t))) pts += 0.6;
    const minimo = tok.length >= 2 ? 2.0 : 1.0;
    if (pts > melhorPts && pts >= minimo) { melhorPts = pts; melhor = id; }
  }
  return melhor;
}

/** Retorna URLs verificadas { thumb, video, frames, repcountSlug } para o exercício (prioriza RepCount 3D, fallback free-exercise-db). */
export function imagensExercicio(exId, nomeFallback = '') {
  let idRef = exId;
  if (!REPCOUNT_SLUGS[idRef] && !MIDIA_EXERCICIOS[idRef] && !(typeof idRef === 'string' && idRef.startsWith('rc-'))) {
    const achado = acharPorNome(nomeFallback || idRef);
    if (achado) idRef = achado;
  }
  const rc = REPCOUNT_SLUGS[idRef];
  const pasta = MIDIA_EXERCICIOS[idRef];
  const f0 = pasta ? `${BASE_CDN}/${pasta}/0.jpg` : null;
  const f1 = pasta ? `${BASE_CDN}/${pasta}/1.jpg` : null;
  const frames = f0 && f1 ? [f0, f1] : [];
  if (rc) {
    const [slug, temVid] = rc;
    return {
      thumb: `${RC_BASE}/images/exercises/${slug}.jpg`,
      video: temVid ? `${RC_BASE}/videos/exercises/${slug}.mp4` : null,
      frames,
      repcountSlug: slug,
    };
  }
  if (typeof idRef === 'string' && idRef.startsWith('rc-')) {
    const slug = idRef.slice(3);
    return {
      thumb: `${RC_BASE}/images/exercises/${slug}.jpg`,
      video: `${RC_BASE}/videos/exercises/${slug}.mp4`,
      frames: [],
      repcountSlug: slug,
    };
  }
  if (!frames.length) return null;
  return { thumb: f0, video: null, frames, repcountSlug: null };
}

/** Gera lista numerada de instruções claras em português para qualquer exercício. */
export function instrucoesExercicio(def) {
  if (!def) return ['Execute o movimento com amplitude completa e controle postural.'];
  if (INSTRUCOES_ESPECIFICAS[def.id]) return INSTRUCOES_ESPECIFICAS[def.id];

  const cat = String(def.categoria || '').toLowerCase();
  const faixa = def.faixaReps ? `${def.faixaReps[0]}–${def.faixaReps[1]} repetições` : 'a faixa alvo';
  const passoBase = [];
  if (cat.includes('lpo')) {
    passoBase.push('Posicione os pés firmes, coluna neutra e braços estendidos antes do primeiro puxão.');
    passoBase.push('Mantenha a barra próxima ao corpo e acelere com a extensão tripla (tornozelo, joelho e quadril).');
    passoBase.push('Receba a barra em posição estável com abdômen firme e controle total do equilíbrio.');
  } else if (cat.includes('peito')) {
    passoBase.push('Estabilize as escápulas contra o banco (ou tronco firme no chão) e trave o core.');
    passoBase.push('Desça a carga com controle de 2 segundos até sentir alongamento confortável no peitoral.');
    passoBase.push('Empurre de forma firme expirando no topo sem perder o alinhamento dos punhos.');
  } else if (cat.includes('costa')) {
    passoBase.push('Mantenha coluna neutra, ombros longe das orelhas e core estabilizado.');
    passoBase.push('Inicie a puxada retraindo as escápulas e trazendo os cotovelos junto ao tronco.');
    passoBase.push('Segure a contração por 1 segundo e retorne devagar até o alongamento completo.');
  } else if (cat.includes('perna')) {
    passoBase.push('Pés firmes apoiados por inteiro no chão e joelhos alinhados à ponta dos pés.');
    passoBase.push('Desça controlando o movimento com coluna neutra e respiração travada no abdômen.');
    passoBase.push('Empurre o chão com firmeza na subida expirando ao finalizar a repetição.');
  } else if (cat.includes('ombro')) {
    passoBase.push('Mantenha o tronco firme sem balançar e escápulas organizadas.');
    passoBase.push('Eleve ou empurre a carga em arco controlado mantendo tensão constante no deltoide.');
    passoBase.push('Retorne devagar à posição inicial evitando deixar o peso cair.');
  } else if (cat.includes('bra')) {
    passoBase.push('Fixe os cotovelos ao lado do corpo (ou acima da cabeça) evitando impulso com a lombar.');
    passoBase.push('Execute a fase concêntrica com contração máxima no topo por um instante.');
    passoBase.push('Desça lentamente controlando toda a extensão muscular.');
  } else {
    passoBase.push('Organize a postura, estabilize o abdômen e posicione a carga com segurança.');
    passoBase.push('Realize o movimento em velocidade controlada com amplitude completa.');
    passoBase.push('Respire de forma constante e mantenha tensão no músculo alvo até o fim da série.');
  }
  if (def.dica) passoBase.push(def.dica);
  passoBase.push(`Busque qualidade técnica dentro de ${faixa}, mantendo o ritmo constante.`);
  return passoBase;
}
