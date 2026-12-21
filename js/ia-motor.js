// ia-motor.js — seletor unificado de motor/modelo de IA e fallback automático.
// Reaproveitado por "Ler rótulo" (views/foto-ia.js), Nutricionista/Personal IA (views/especialista-ui.js)
// e consultas periódicas (js/consulta.js), sem duplicação.
//
// Ordem de prioridade fixa:
// 1) ponte-agy      — Ponte Tailscale → Antigravity Helium
// 2) ponte-claude   — Ponte Tailscale → Claude Code
// 3) gemini-worker  — Gemini API pelo Worker (rodízio de chaves, cota grátis)
// 4) gemini-app     — Gemini do app (copiar prompt e abrir)

import { lerPonte, salvarPonte, verificarPonteRapido, lerChaves } from './ia.js';
import { lerWorkerUrl, lerSessaoWorker } from './worker-cli.js';
import { restantesHoje } from './ia-cota.js';
import { esc } from './ui.js';

export const ORDEM_MOTORES = ['ponte-agy', 'ponte-claude', 'gemini-worker', 'gemini-app'];

export const MOTORES_INFO = {
  'ponte-agy': {
    id: 'ponte-agy',
    curto: 'Helium',
    rotulo: 'Antigravity Helium',
    origem: 'Tailscale',
    ponteMotor: 'agy',
    automatico: true,
    tamanhoDossie: 'completo',
  },
  'ponte-claude': {
    id: 'ponte-claude',
    curto: 'Claude',
    rotulo: 'Claude Code',
    origem: 'Tailscale',
    ponteMotor: 'claude',
    automatico: true,
    tamanhoDossie: 'completo',
  },
  'gemini-worker': {
    id: 'gemini-worker',
    curto: 'Gemini API',
    rotulo: 'Gemini API',
    origem: 'Worker',
    ponteMotor: null,
    automatico: true,
    tamanhoDossie: 'resumido',
  },
  'gemini-app': {
    id: 'gemini-app',
    curto: 'App Gemini',
    rotulo: 'Gemini do app',
    origem: 'Copiar prompt',
    ponteMotor: null,
    automatico: false,
    tamanhoDossie: 'completo',
  },
};

export const OPCOES_MODELO_PONTE = {
  'ponte-agy': [
    ['rapido', 'Helium baixo'],
    ['equilibrado', 'Helium médio'],
    ['analitico', 'Neon'],
  ],
  'ponte-claude': [
    ['rapido', 'Haiku'],
    ['analitico', 'Sonnet'],
  ],
};

export const ehMotorPonte = (id) => id === 'ponte-agy' || id === 'ponte-claude';

export function opcoesModeloParaMotor(motorId) {
  return OPCOES_MODELO_PONTE[motorId] || [];
}

export function normalizarModeloParaMotor(motorId, modelo) {
  const m = String(modelo || 'rapido');
  if (motorId === 'ponte-claude') return m === 'rapido' ? 'rapido' : 'analitico';
  if (motorId === 'ponte-agy') return ['rapido', 'equilibrado', 'analitico'].includes(m) ? m : 'rapido';
  return 'rapido';
}

/** Rótulo legível do motor (inclui o modelo da ponte quando aplicável). */
export function rotuloMotor(motorId, modeloPonte = 'rapido') {
  const info = MOTORES_INFO[motorId];
  if (!info) return 'IA';
  if (motorId === 'ponte-agy') {
    const m = modeloPonte === 'analitico' ? 'Neon' : modeloPonte === 'equilibrado' ? 'Helium médio' : 'Helium';
    return `Antigravity ${m}`;
  }
  if (motorId === 'ponte-claude') {
    const m = modeloPonte === 'rapido' ? 'Haiku' : 'Sonnet';
    return `Claude Code (${m})`;
  }
  return info.rotulo;
}

/**
 * Testa rápido quais motores estão disponíveis agora e seleciona o primeiro que responde
 * seguindo exatamente a ordem: ponte-agy → ponte-claude → gemini-worker → gemini-app.
 * Todas as dependências são injetáveis para testes determinísticos.
 */
export async function detectarMotoresIA({
  forcar = false,
  timeoutMs = 2500,
  lerPonteFn = lerPonte,
  verificarPonteFn = verificarPonteRapido,
  temWorkerFn = () => !!(lerWorkerUrl() && lerSessaoWorker()),
  temChaveLocalFn = () => lerChaves().length > 0,
  onlineFn = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
  restantesHojeFn = restantesHoje,
} = {}) {
  const ponte = lerPonteFn() || {};
  let ponteRes = { ok: false, motivo: 'nao_configurada', motores: [] };

  if (ponte.url && ponte.modo !== 'gemini') {
    try {
      const r = await verificarPonteFn({ forcar, timeoutMs });
      ponteRes = r && typeof r === 'object' ? r : { ok: false, motivo: 'erro', motores: [] };
    } catch {
      ponteRes = { ok: false, motivo: 'offline', motores: [] };
    }
  } else if (ponte.url && ponte.modo === 'gemini') {
    ponteRes = { ok: false, motivo: 'desativada_modo_gemini', motores: [] };
  }

  const ponteMotores = ponteRes.ok
    ? (Array.isArray(ponteRes.motores) ? ponteRes.motores : ['agy'])
    : [];
  const temAgy = ponteRes.ok && ponteMotores.includes('agy');
  const temClaude = ponteRes.ok && ponteMotores.includes('claude');

  const online = !!onlineFn();
  const temWorker = !!temWorkerFn();
  const temChaveLocal = !!temChaveLocalFn();
  const cotaOk = Number(restantesHojeFn()) > 0;
  const temGeminiApi = online && (temWorker || temChaveLocal) && cotaOk;
  const motivoGemini = !online
    ? 'offline'
    : !(temWorker || temChaveLocal)
      ? 'sem_sessao'
      : !cotaOk
        ? 'cota_esgotada'
        : 'ok';

  const lista = [
    {
      ...MOTORES_INFO['ponte-agy'],
      disponivel: temAgy,
      motivo: temAgy ? 'ok' : (ponteRes.ok ? 'cli_ausente' : (ponteRes.motivo || 'offline')),
    },
    {
      ...MOTORES_INFO['ponte-claude'],
      disponivel: temClaude,
      motivo: temClaude ? 'ok' : (ponteRes.ok ? 'cli_ausente' : (ponteRes.motivo || 'offline')),
    },
    {
      ...MOTORES_INFO['gemini-worker'],
      disponivel: temGeminiApi,
      motivo: motivoGemini,
    },
    {
      ...MOTORES_INFO['gemini-app'],
      disponivel: true,
      motivo: 'manual',
    },
  ];

  const mapa = Object.fromEntries(lista.map((m) => [m.id, m]));
  const primeiroOk = lista.find((m) => m.disponivel) || mapa['gemini-app'];
  return {
    lista,
    mapa,
    selecionado: primeiroOk.id,
    ponteConfigurada: !!ponte.url,
    ponteOk: !!ponteRes.ok,
    ponteMotores,
    verificadoEm: Date.now(),
  };
}

/**
 * Monta a cadeia de tentativas começando pelo motor escolhido pelo usuário e seguindo
 * os próximos na ordem de prioridade (pula motores sabidamente indisponíveis).
 */
export function cadeiaFallback(motorEscolhido, disponibilidade = null, { incluirManual = true } = {}) {
  const escolhido = ORDEM_MOTORES.includes(motorEscolhido) ? motorEscolhido : ORDEM_MOTORES[0];
  const mapa = disponibilidade?.mapa || disponibilidade || null;
  const disp = (id) => {
    if (id === 'gemini-app') return incluirManual;
    if (!mapa || !mapa[id]) return true;
    return mapa[id].disponivel !== false;
  };

  if (escolhido === 'gemini-app') return incluirManual ? ['gemini-app'] : [];

  const idx = ORDEM_MOTORES.indexOf(escolhido);
  const seguintes = ORDEM_MOTORES.slice(idx + 1);
  const cadeia = [escolhido];
  for (const id of seguintes) {
    if (!incluirManual && id === 'gemini-app') continue;
    if (disp(id)) cadeia.push(id);
  }
  return cadeia;
}

/**
 * Executa uma chamada de IA respeitando o motor escolhido e fazendo fallback automático
 * para o próximo motor da prioridade caso o escolhido falhe no meio.
 * `executarMotor(motorId)` deve retornar os dados (ou lançar erro).
 */
export async function executarComFallback({
  motorEscolhido,
  modeloPonte = 'rapido',
  disponibilidade = null,
  permitirManual = true,
  executarMotor,
} = {}) {
  const solicitado = ORDEM_MOTORES.includes(motorEscolhido) ? motorEscolhido : ORDEM_MOTORES[0];
  const cadeia = cadeiaFallback(solicitado, disponibilidade, { incluirManual: permitirManual });
  const erros = [];

  for (const motorId of cadeia) {
    if (motorId === 'gemini-app') {
      const houveFallback = solicitado !== 'gemini-app';
      const avisoFallback = houveFallback
        ? `${rotuloMotor(solicitado, modeloPonte)} falhou — use o Gemini do app (copie o prompt).`
        : '';
      return {
        ok: true,
        manual: true,
        dados: null,
        motorUsado: 'gemini-app',
        motorSolicitado: solicitado,
        rotuloUsado: rotuloMotor('gemini-app', modeloPonte),
        fallback: houveFallback,
        avisoFallback,
        erros,
      };
    }

    try {
      const dados = await executarMotor(motorId, {
        modeloPonte: normalizarModeloParaMotor(motorId, modeloPonte),
        tamanhoDossie: MOTORES_INFO[motorId]?.tamanhoDossie || 'resumido',
      });
      const houveFallback = motorId !== solicitado;
      const avisoFallback = houveFallback
        ? `${rotuloMotor(solicitado, modeloPonte)} falhou — respondeu: ${rotuloMotor(motorId, modeloPonte)}.`
        : '';
      return {
        ok: true,
        manual: false,
        dados,
        motorUsado: motorId,
        motorSolicitado: solicitado,
        rotuloUsado: rotuloMotor(motorId, modeloPonte),
        fallback: houveFallback,
        avisoFallback,
        erros,
      };
    } catch (e) {
      erros.push({ motor: motorId, erro: e?.message || 'Falha ao responder.' });
    }
  }

  return {
    ok: false,
    manual: false,
    dados: null,
    motorUsado: null,
    motorSolicitado: solicitado,
    rotuloUsado: '',
    fallback: false,
    avisoFallback: '',
    erros,
  };
}

/**
 * Converte a preferência salva da ponte (`lerPonte()`) em motor inicial antes do probe terminar.
 */
export function motorInicialPreferido(ponte = lerPonte()) {
  if (ponte?.url && ponte.modo !== 'gemini') {
    return ponte.motor === 'claude' ? 'ponte-claude' : 'ponte-agy';
  }
  return 'gemini-worker';
}

/** Salva a escolha do usuário quando ele troca de motor/modelo da ponte. */
export function salvarEscolhaMotor(motorId, modeloPonte) {
  if (motorId === 'ponte-agy') salvarPonte({ motor: 'agy', ...(modeloPonte ? { modelo: normalizarModeloParaMotor(motorId, modeloPonte) } : {}) });
  else if (motorId === 'ponte-claude') salvarPonte({ motor: 'claude', ...(modeloPonte ? { modelo: normalizarModeloParaMotor(motorId, modeloPonte) } : {}) });
}

/**
 * Renderiza o seletor compacto de motor de IA (Kit UI v3):
 * "Vai responder: <motor>" + chips clicáveis de 1 toque + seletor de modelo quando Tailscale está ativo.
 */
export function renderChipsMotorHtml({
  estadoMotores = null,
  motorSelecionado = 'gemini-worker',
  modeloPonte = 'rapido',
  verificando = false,
  compacto = false,
} = {}) {
  const lista = estadoMotores?.lista || ORDEM_MOTORES.map((id) => ({
    ...MOTORES_INFO[id],
    disponivel: id === 'gemini-app' || id === motorSelecionado,
  }));
  const modNorm = normalizarModeloParaMotor(motorSelecionado, modeloPonte);
  const opcoesMod = ehMotorPonte(motorSelecionado) ? opcoesModeloParaMotor(motorSelecionado) : [];
  const rotAtivo = verificando ? 'Verificando motores…' : rotuloMotor(motorSelecionado, modNorm);
  const dotCls = verificando ? ' checando' : (estadoMotores?.mapa?.[motorSelecionado]?.disponivel !== false ? ' on' : '');

  return `<div class="ia-motor-box${compacto ? ' compacto' : ''}" data-ia-motor-box>
    <div class="ia-motor-top">
      <span class="ia-motor-status">
        <i class="ia-motor-dot${dotCls}" aria-hidden="true"></i>
        <span>Vai responder: <b>${esc(rotAtivo)}</b></span>
      </span>
      ${estadoMotores?.ponteConfigurada && !estadoMotores?.ponteOk && !verificando
        ? '<button type="button" class="ia-motor-recheck" data-ia-rechecar>Testar ponte</button>'
        : ''}
    </div>
    <div class="ia-motor-chips" role="group" aria-label="Escolher motor de IA">
      ${lista.map((m) => {
        const ativo = m.id === motorSelecionado;
        const off = !verificando && !m.disponivel;
        return `<button type="button" class="ia-motor-chip${ativo ? ' ativo' : ''}${off ? ' off' : ''}" data-ia-motor="${m.id}" aria-pressed="${ativo}" title="${esc(m.rotulo)}${off ? ' (indisponível agora)' : ''}">
          <i class="ia-chip-dot${m.disponivel ? ' on' : ''}" aria-hidden="true"></i>
          <span>${esc(m.curto)}</span>
        </button>`;
      }).join('')}
    </div>
    ${opcoesMod.length ? `<div class="ia-modelo-row" role="group" aria-label="Modelo da ponte">
      <span class="ia-modelo-lbl">Modelo:</span>
      ${opcoesMod.map(([val, rot]) => `<button type="button" class="ia-modelo-chip${modNorm === val ? ' ativo' : ''}" data-ia-modelo="${val}" aria-pressed="${modNorm === val}">${esc(rot)}</button>`).join('')}
    </div>` : ''}
  </div>`;
}
