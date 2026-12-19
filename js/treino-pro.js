// treino-pro.js — recursos PRO de treino (puros, testáveis, zero dependências):
// - Mesociclo e RIR alvo (inspirado no RP Hypertrophy)
// - Autorregulação pós-exercício (pump / dor muscular / dor articular / esforço)
// - Histórico e gráfico SVG de evolução por exercício (estilo Hevy Pro)
// - Padrões de força relativa e Strength Score (Hevy Strength Level / Symmetric Strength / Fitbod)
// - Heatmap de consistência de 12 semanas

import { calcular1RM, ordenarSessoes, volumeSessao, limparTextoCorrompido } from './treino.js';
import { chaveData, somarDias } from './utils.js';

const escSvg = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const diasEntre = (a, b) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(a || '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(b || ''))) return 0;
  const ms = new Date(`${b}T12:00`) - new Date(`${a}T12:00`);
  return Number.isFinite(ms) ? Math.round(ms / 86400000) : 0;
};

// ---------- 1. Mesociclo & RIR alvo (RP Hypertrophy) ----------

export function criarMesociclo({ nome = 'Mesociclo atual', semanasAcumulo = 4, inicio = chaveData() } = {}) {
  const ac = Math.max(3, Math.min(8, Math.round(Number(semanasAcumulo) || 4)));
  return {
    id: `meso-${Date.now()}`,
    nome: String(nome || 'Mesociclo atual').trim().slice(0, 50),
    inicio,
    semanasAcumulo: ac,
    totalSemanas: ac + 1,   // última semana = deload
  };
}

export function mesocicloStatus(meso, hoje = chaveData()) {
  if (!meso?.inicio) return null;
  const ac = Math.max(3, Math.min(8, Number(meso.semanasAcumulo) || 4));
  const totalSemanas = ac + 1;
  const diasBrutos = diasEntre(meso.inicio, hoje);
  const dias = Math.max(0, diasBrutos);
  const naoIniciado = diasBrutos < 0;
  const semanaBruta = Math.floor(dias / 7) + 1;
  const concluido = !naoIniciado && semanaBruta > totalSemanas;
  const semana = Math.min(totalSemanas, semanaBruta);
  const ehDeload = !concluido && !naoIniciado && semana === totalSemanas;
  const rirAlvo = concluido ? '' : ehDeload ? '4' : semana === 1 ? '3' : semana === 2 ? '2' : semana === 3 ? '1' : '0–1';
  const faseLabel = naoIniciado ? 'Aguardando início' : concluido ? 'Concluído' : ehDeload ? 'Deload' : `Acúmulo · Sem. ${semana}/${ac}`;
  const pct = concluido ? 100 : Math.min(100, Math.round((Math.min(dias, totalSemanas * 7) / (totalSemanas * 7)) * 100));
  const dica = naoIniciado
    ? `Começa em ${meso.inicio.split('-').reverse().join('/')}.`
    : concluido
      ? 'Mesociclo concluído! Inicie um novo ciclo quando estiver pronto.'
      : ehDeload
        ? 'Semana de descarga: corte ~50% das séries e use ~75% da carga para dissipar fadiga.'
        : semana === 1
          ? 'Comece conservador (RIR 3): foque em técnica limpa e amplitude completa.'
          : `Mire RIR ${rirAlvo} nas séries de trabalho e progrida carga ou reps onde houver folga.`;
  return { semana, totalSemanas, semanasAcumulo: ac, ehDeload, concluido, naoIniciado, rirAlvo, faseLabel, pct, dica };
}

// ---------- 2. Autorregulação pós-exercício (RP Hypertrophy) ----------

/**
 * Avalia feedback em escala 1–3:
 * pump (1 baixo, 2 bom, 3 forte), dorMuscular (1 nenhuma, 2 moderada, 3 excessiva),
 * dorArticular (1 nenhuma, 2 leve, 3 alta), esforco (1 fácil, 2 no ponto, 3 no limite).
 */
export function avaliarFeedbackRP({ pump = 2, dorMuscular = 2, dorArticular = 1, esforco = 2 } = {}) {
  const dm = Number(dorMuscular) || 2;
  const da = Number(dorArticular) || 1;
  const ef = Number(esforco) || 2;
  const pp = Number(pump) || 2;
  if (da >= 3) {
    return { acao: 'proteger', deltaSeries: -1, resumo: 'Dor articular alta: reduza 1 série ou troque por variação mais confortável.' };
  }
  if (dm >= 3 || ef >= 3) {
    return { acao: 'reduzir', deltaSeries: -1, resumo: 'Fadiga alta: reduza 1 série na próxima semana para recuperar bem.' };
  }
  if (da <= 1 && dm <= 1 && ef <= 1 && pp <= 2) {
    return { acao: 'aumentar', deltaSeries: 1, resumo: 'Recuperação sobrando: adicione +1 série na próxima semana.' };
  }
  return { acao: 'manter', deltaSeries: 0, resumo: 'Estímulo no ponto ótimo: mantenha as séries e busque progredir carga/reps.' };
}

// ---------- 3. Evolução por exercício & Gráfico SVG (Hevy Pro) ----------

export function historicoExercicio(exercicioId, sessoes = [], { diasPeriodo = 0, agoraMs = Date.now() } = {}) {
  const corte = diasPeriodo > 0 ? agoraMs - diasPeriodo * 86400000 : 0;
  const ord = [...ordenarSessoes(sessoes)].reverse();
  const pontos = [];
  for (const ses of ord) {
    const ts = ses.fimMs || ses.inicioMs || (ses.data ? Date.parse(`${ses.data}T12:00:00Z`) : 0);
    if (corte > 0 && ts && ts < corte) continue;
    const item = (ses.exercicios || []).find((e) => e.id === exercicioId);
    if (!item) continue;
    let melhor1RM = 0, maiorCarga = 0, volume = 0, melhorVolumeSerie = 0, repsTotais = 0, melhorSerie = '';
    for (const s of item.series || []) {
      if (s.tipo === 'aquec' || s.feita === false || !(Number(s.reps) > 0)) continue;
      const kg = Number(s.kg) || 0, reps = Number(s.reps) || 0;
      const rm = calcular1RM(kg, reps);
      if (rm > melhor1RM) { melhor1RM = rm; melhorSerie = `${kg}×${reps}`; }
      if (kg > maiorCarga) maiorCarga = kg;
      const volSer = kg * reps;
      if (volSer > melhorVolumeSerie) melhorVolumeSerie = volSer;
      if (kg > 0) volume += volSer;
      repsTotais += reps;
    }
    if (melhor1RM > 0 || volume > 0 || repsTotais > 0) {
      pontos.push({
        data: ses.data || chaveData(new Date(ses.inicioMs || Date.now())),
        melhor1RM: Math.round(melhor1RM * 10) / 10,
        maiorCarga: Math.round(maiorCarga * 10) / 10,
        melhorVolumeSerie: Math.round(melhorVolumeSerie * 10) / 10,
        volume: Math.round(volume),
        repsTotais,
        melhorSerie,
      });
    }
  }
  return pontos;
}

/** Calcula recordes gerais (maior peso, melhor volume de série, melhor 1RM) e tabela por número de repetições (Hevy). */
export function recordesPorRepeticao(exercicioId, sessoes = []) {
  const mapaReps = new Map();
  let maiorPeso = { kg: 0, reps: 0, data: '' };
  let melhorVolumeSerie = { kg: 0, reps: 0, vol: 0, data: '' };
  let melhor1RM = { rm: 0, kg: 0, reps: 0, data: '' };
  for (const ses of ordenarSessoes(sessoes)) {
    const dt = ses.data || '';
    const item = (ses.exercicios || []).find((e) => e.id === exercicioId);
    if (!item) continue;
    for (const s of item.series || []) {
      if (s.tipo === 'aquec' || s.feita === false) continue;
      const kg = Number(s.kg) || 0;
      const reps = Math.round(Number(s.reps) || 0);
      if (reps <= 0) continue;
      if (kg > maiorPeso.kg || (kg === maiorPeso.kg && kg > 0 && reps > maiorPeso.reps)) {
        maiorPeso = { kg, reps, data: dt };
      }
      const vol = kg * reps;
      if (vol > melhorVolumeSerie.vol) {
        melhorVolumeSerie = { kg, reps, vol: Math.round(vol * 10) / 10, data: dt };
      }
      const rm = calcular1RM(kg, reps);
      if (rm > melhor1RM.rm) {
        melhor1RM = { rm: Math.round(rm * 10) / 10, kg, reps, data: dt };
      }
      const atual = mapaReps.get(reps);
      if (!atual || kg > atual.kg) {
        mapaReps.set(reps, { reps, kg, data: dt });
      }
    }
  }
  const porReps = [...mapaReps.values()].sort((a, b) => a.reps - b.reps);
  return { maiorPeso, melhorVolumeSerie, melhor1RM, porReps };
}

/** Histórico detalhado por sessão (estilo Hevy Print 5: nome do treino, data, séries individuais). */
export function historicoDetalhadoExercicio(exercicioId, sessoes = []) {
  const saida = [];
  for (const ses of ordenarSessoes(sessoes)) {
    const item = (ses.exercicios || []).find((e) => e.id === exercicioId);
    if (!item) continue;
    const series = (item.series || []).filter((s) => s.feita !== false).map((s, i) => ({
      num: i + 1,
      tipo: s.tipo || 'trabalho',
      kg: Number(s.kg) || 0,
      reps: Number(s.reps) || 0,
    }));
    if (!series.length) continue;
    saida.push({
      id: ses.id,
      nome: limparTextoCorrompido(ses.nome || 'Treino') || 'Treino',
      data: ses.data || chaveData(new Date(ses.inicioMs || Date.now())),
      inicioMs: ses.inicioMs || 0,
      series,
    });
  }
  return saida;
}

export function graficoExercicioSVG(pontos = [], campo = 'melhorVolumeSerie', unidade = 'kg') {
  if (!pontos.length) {
    return `<div class="hv-empty-chart" role="img" aria-label="Sem dados nesse período">
      <svg class="i g" aria-hidden="true" style="width:36px;height:36px;opacity:.65"><use href="icons/sprite.svg#chart-line"/></svg>
      <span>Sem dados nesse período</span>
    </div>`;
  }
  const vals = pontos.map((p) => Number(p[campo]) || 0);
  const minV = Math.min(...vals), maxV = Math.max(...vals);
  const padV = maxV === minV ? Math.max(1, maxV * 0.1) : (maxV - minV) * 0.15;
  const yMin = Math.max(0, minV - padV);
  const yMax = maxV + padV;
  const span = Math.max(1, yMax - yMin);
  const W = 360, H = 178, padL = 42, padR = 14, padT = 26, padB = 28;
  const uw = W - padL - padR, uh = H - padT - padB;
  const fmtDt = (dt) => {
    const s = String(dt || '');
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s.slice(8, 10)}/${s.slice(5, 7)}` : s.slice(0, 10);
  };
  const fmtDtLong = (dt) => {
    const s = String(dt || '');
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(2, 4)}` : s.slice(0, 10);
  };
  const fmtVal = (v) => (Math.round(v * 10) / 10).toLocaleString('pt-BR');
  const coords = vals.map((v, i) => {
    const x = pontos.length === 1 ? padL + uw / 2 : padL + (i / (pontos.length - 1)) * uw;
    const y = padT + uh - ((v - yMin) / span) * uh;
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10, v, fmtDtLong(pontos[i].data)];
  });
  const dLinha = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join(' ');
  const dArea = `${dLinha} L${coords.at(-1)[0]} ${padT + uh} L${coords[0][0]} ${padT + uh} Z`;
  const pico = Math.max(...vals);
  const atual = vals.at(-1);
  const midV = (yMin + yMax) / 2;
  const gradId = `tpg-${String(campo).replace(/[^a-z0-9]/gi, '')}`;
  const unSeg = escSvg(unidade);
  const campoSeg = escSvg(campo);
  return `<div class="tp-chart-wrap">
    <div class="tp-chart-read" data-tp-read>
      <span>Atual: <b class="num">${fmtVal(atual)} ${unSeg}</b></span>
      <span class="mudo">Pico: <b class="num">${fmtVal(pico)} ${unSeg}</b></span>
    </div>
    <svg class="tp-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolução de ${campoSeg}: atual ${atual} ${unSeg}, pico ${pico} ${unSeg}" data-un="${unSeg}">
      <defs>
        <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--acento)" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="var(--acento)" stop-opacity="0.02"/>
        </linearGradient>
      </defs>
      ${[yMax, midV, yMin].map((v) => {
        const y = Math.round((padT + uh - ((v - yMin) / span) * uh) * 10) / 10;
        return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="var(--borda)" stroke-dasharray="3 3" opacity=".75"/>
          <text x="${padL - 6}" y="${y + 3.5}" text-anchor="end" fill="var(--txt2)" font-size="10">${escSvg(Math.round(v).toLocaleString('pt-BR'))}</text>`;
      }).join('')}
      <line x1="${padL}" y1="${padT + uh}" x2="${W - padR}" y2="${padT + uh}" stroke="var(--borda)"/>
      ${coords.length > 1 ? `<path d="${dArea}" fill="url(#${gradId})"/>` : ''}
      <path d="${dLinha}" fill="none" stroke="var(--acento)" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>
      <line class="tp-cursor" x1="0" x2="0" y1="${padT}" y2="${padT + uh}" stroke="var(--acento)" stroke-width="1.2" stroke-dasharray="3 3" visibility="hidden"/>
      ${coords.map(([x, y, v, dt], i) => `<circle class="tp-pt" data-i="${i}" data-x="${x}" data-y="${y}" data-dt="${escSvg(dt)}" data-val="${escSvg(fmtVal(v))}" cx="${x}" cy="${y}" r="${coords.length > 26 ? 2.6 : 4}" fill="var(--sup)" stroke="var(--acento)" stroke-width="2.1"/>`).join('')}
      <g class="tp-tip" hidden><rect rx="7" height="22" fill="var(--txt)"/><text fill="var(--bg)" font-size="10.5" font-weight="600"></text></g>
      <text x="${padL}" y="${H - 8}" fill="var(--txt2)" font-size="10">${escSvg(fmtDt(pontos[0].data))}</text>
      ${pontos.length > 2 ? `<text x="${padL + uw / 2}" y="${H - 8}" text-anchor="middle" fill="var(--txt2)" font-size="10">${escSvg(fmtDt(pontos[Math.floor(pontos.length / 2)].data))}</text>` : ''}
      <text x="${W - padR}" y="${H - 8}" text-anchor="end" fill="var(--txt2)" font-size="10">${escSvg(fmtDt(pontos.at(-1).data))}</text>
    </svg>
  </div>`;
}

// ---------- 4. Padrões de Força Relativa & Strength Score ----------

export const PADROES_FORCA = [
  { id: 'agachamento-livre', nome: 'Agachamento', mults: [0.75, 1.0, 1.4, 1.85, 2.3] },
  { id: 'levantamento-terra', nome: 'Terra', mults: [1.0, 1.3, 1.75, 2.25, 2.75] },
  { id: 'supino-reto-barra', nome: 'Supino reto', mults: [0.55, 0.75, 1.05, 1.4, 1.75] },
  { id: 'desenvolvimento-barra', nome: 'Desenvolvimento', mults: [0.35, 0.5, 0.7, 0.95, 1.2] },
  { id: 'remada-curvada-barra', nome: 'Remada curvada', mults: [0.5, 0.7, 0.95, 1.25, 1.55] },
  { id: 'power-clean', nome: 'Power clean', mults: [0.5, 0.7, 0.95, 1.25, 1.55] },
];

const NIVEIS = ['Iniciante', 'Novato', 'Intermediário', 'Avançado', 'Elite'];

export function avaliarForcaRelativa(sessoes = [], pesoKg = 0, sexo = 'M') {
  const peso = Number(pesoKg) || 0;
  if (!(peso > 0)) return { scoreGeral: 0, nivelGeral: '—', levantamentos: [] };
  const fatorSexo = sexo === 'F' ? 0.72 : 1.0;

  const levantamentos = [];
  for (const p of PADROES_FORCA) {
    let maxRM = 0;
    for (const ses of sessoes) {
      for (const ex of ses.exercicios || []) {
        if (ex.id !== p.id) continue;
        for (const s of ex.series || []) {
          if (s.tipo === 'aquec' || s.feita === false) continue;
          const rm = calcular1RM(s.kg, s.reps);
          if (rm > maxRM) maxRM = rm;
        }
      }
    }
    if (maxRM <= 0) continue;
    const ratio = maxRM / peso;
    const limites = p.mults.map((m) => m * fatorSexo);
    let idx = 0;
    for (let i = 0; i < limites.length; i++) if (ratio >= limites[i]) idx = i;
    const proximo = idx < limites.length - 1 ? limites[idx + 1] : limites[idx];
    const base = limites[idx];
    const pctProximo = idx === limites.length - 1 ? 100 : Math.max(0, Math.min(100, Math.round(((ratio - base) / Math.max(0.01, proximo - base)) * 100)));
    const score = Math.min(100, Math.round((ratio / limites[4]) * 100));
    levantamentos.push({
      id: p.id,
      nome: p.nome,
      rm: Math.round(maxRM * 10) / 10,
      ratio: Math.round(ratio * 100) / 100,
      nivel: NIVEIS[idx],
      proximoNivel: idx < NIVEIS.length - 1 ? NIVEIS[idx + 1] : null,
      pctProximo,
      score,
    });
  }

  if (!levantamentos.length) return { scoreGeral: 0, nivelGeral: '—', levantamentos: [] };
  const scoreGeral = Math.round(levantamentos.reduce((s, l) => s + l.score, 0) / levantamentos.length);
  const nivelGeral = scoreGeral >= 92 ? 'Elite' : scoreGeral >= 75 ? 'Avançado' : scoreGeral >= 55 ? 'Intermediário' : scoreGeral >= 38 ? 'Novato' : 'Iniciante';
  return { scoreGeral, nivelGeral, levantamentos };
}

// ---------- 5. Consistência (12 semanas / 84 dias) ----------

export function gradeConsistenciaTreino(sessoes = [], hoje = chaveData(), semanas = 12) {
  const sems = Math.max(1, Math.min(52, Math.round(Number(semanas) || 12)));
  const totalDias = sems * 7;
  const mapa = new Map();
  for (const s of sessoes) {
    const dt = s.data || (s.inicioMs ? chaveData(new Date(s.inicioMs)) : null);
    if (!dt) continue;
    const cur = mapa.get(dt) || { treinos: 0, volume: 0 };
    cur.treinos += 1;
    cur.volume += volumeSessao(s).volumeKg;
    mapa.set(dt, cur);
  }
  const dias = [];
  let totalPeriodo = 0;
  for (let i = totalDias - 1; i >= 0; i--) {
    const dt = somarDias(hoje, -i);
    const info = mapa.get(dt) || { treinos: 0, volume: 0 };
    totalPeriodo += info.treinos;
    dias.push({ data: dt, treinos: info.treinos, volume: Math.round(info.volume) });
  }
  // sequência de semanas consecutivas com pelo menos 1 treino
  let sequenciaSemanas = 0;
  for (let w = 0; w < sems; w++) {
    const fim = dias.length - w * 7;
    const ini = Math.max(0, fim - 7);
    const temTreino = dias.slice(ini, fim).some((d) => d.treinos > 0);
    if (temTreino) sequenciaSemanas += 1;
    else if (w > 0) break;   // semana atual em andamento não quebra sequência se ainda não treinou
  }
  return { dias, sequenciaSemanas, totalPeriodo };
}
