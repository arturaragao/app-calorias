// app.js — inicialização, roteamento por hash, tema e service worker.

import { iniciarDB, db, db as bancoDados } from './db.js';
import { estado, carregarEstado } from './state.js';
import { $, $$, aviso, abrirFolha, fecharFolha, esqueleto, esc, rascunhoPendente, reabrirPendente } from './ui.js';
import { chaveData } from './utils.js';
import { clientId, agendarPush, puxarSeMaisNovo, tokenValido, estadoDrive, backupDevido, obterToken, enviarBackup, baixarBackup } from './drive.js';
import { montarBackup, importar, mesclarBackup } from './backup.js';
import { syncNovoDisponivel, iniciarSyncReal, syncInstancia } from './sync-rede.js';
import { abrirDetalhesSync } from './views/sync-ui.js';
import { corDaBolinha, precisaSessaoWorker } from './sync-estado.js';
import { lerWorkerUrl, lerSessaoWorker, autenticarWorker } from './worker-cli.js';
import { carregarBase } from './foods.js';
import { limparEquivalentesCache } from './micros.js';
import { exigeLogin, lerSessaoAuth, renderTelaLogin } from './auth.js';
import { aplicarCores } from './cores.js';
import { folhaOrganizar } from './layout.js';
import { calcularFimSugerido, corrigirDuracaoDataAlvo, CHAVE_FIX_DURACAO_2026_12_19 } from './treino.js';

const ROTAS = {
  diario: () => import('./views/diario.js'),
  nutri: () => import('./views/nutri.js'),
  treino: () => import('./views/treino.js'),
  corpo: () => import('./views/corpo.js'),
  adicionar: () => import('./views/adicionar.js'),
  registros: () => import('./views/registros.js'),
  progresso: () => import('./views/progresso.js'),
  config: () => import('./views/config.js'),
  metas: () => import('./views/metas.js'),
  perfil: () => import('./views/onboarding.js'),
  receita: () => import('./views/receita.js'),
  importar: () => import('./views/importar.js'),
  compartilhado: () => import('./views/compartilhado.js'),
  plano: () => import('./views/plano.js'),
};
const ABA_DA_ROTA = {
  metas: 'config', perfil: 'config', importar: 'config',
  receita: 'diario', compartilhado: 'diario', plano: 'diario',
  registros: 'corpo', progresso: 'corpo',
};

// ---------- Tema ----------
export function aplicarTema(tema) {
  const r = document.documentElement;
  if (tema === 'claro' || tema === 'escuro') {
    r.dataset.tema = tema;
    r.dataset.theme = tema === 'escuro' ? 'dark' : 'light';
  } else {
    delete r.dataset.tema;
    delete r.dataset.theme;
  }
  try { localStorage.setItem('tema', tema); } catch {}
  // barra de status do Android acompanha o fundo (inclusive com cores personalizadas)
  const bg = getComputedStyle(document.body).backgroundColor;
  if (bg) $('meta[name=theme-color]').content = bg;
}

// ---------- Roteamento ----------
// Cada tela define seus handlers em #tela (onclick etc.); zera todos antes de trocar de tela,
// senão o handler da tela anterior continua ativo numa tela que não define o seu.
const HANDLERS_TELA = ['onclick', 'oninput', 'onchange', 'onkeydown', 'onsubmit',
  'onpointerdown', 'onpointermove', 'onpointerup', 'onpointercancel', 'oncontextmenu'];
function limparHandlers(tela) {
  tela._desligarArrastar?.();
  for (const h of HANDLERS_TELA) tela[h] = null;
  const topoEl = $('#topo');
  if (topoEl) topoEl.onclick = null;
  tela.style.touchAction = ''; tela.style.transform = ''; tela.classList.remove('dia-esq', 'dia-dir');
}

const modulosCache = new Map();
async function carregarModulo(rota) {
  if (modulosCache.has(rota)) return modulosCache.get(rota);
  const mod = await ROTAS[rota]();
  modulosCache.set(rota, mod);
  return mod;
}

let navSeq = 0;

export async function navegar() {
  fecharFolha(true);
  const minha = ++navSeq;
  let rota = location.hash.slice(1).split('?')[0] || 'diario';
  if (!estado.perfil && rota !== 'perfil') rota = 'perfil';
  if (!ROTAS[rota]) rota = 'diario';
  const ativa = ABA_DA_ROTA[rota] || rota;
  $$('.nav a').forEach((a) => {
    if (a.dataset.rota === ativa) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  $('.nav').hidden = !estado.perfil;
  const tela = $('#tela');
  const emCache = modulosCache.has(rota);
  const antes = tela.firstElementChild;
  let pronta = false;
  const tEsq = emCache ? null : setTimeout(() => {
    if (minha === navSeq && !pronta && (!tela.firstElementChild || tela.firstElementChild === antes)) tela.innerHTML = esqueleto();
  }, 150);
  try {
    const mod = await carregarModulo(rota);
    if (minha !== navSeq) { if (tEsq) clearTimeout(tEsq); return; }
    limparHandlers(tela);
    tela.dataset.navSeq = String(minha);
    tela.dataset.rotaAtual = rota;
    if (tela.firstElementChild === antes && !emCache) tela.innerHTML = '';
    await mod.render(tela, rota);
    pronta = true; if (tEsq) clearTimeout(tEsq);
    if (minha !== navSeq) return;
    window.scrollTo(0, 0);
    if (!emCache) { tela.classList.remove('entrando'); tela.classList.add('entrando'); }
    if (rota === 'adicionar' && $('#folha')?.hidden && tela.dataset.addSemFoco !== '1') {
      const inpBusca = $('#q', tela);
      const painelBusca = $('#add-painel-buscar', tela);
      if (inpBusca && painelBusca && !painelBusca.hidden && document.activeElement !== inpBusca) {
        try { inpBusca.focus({ preventScroll: true }); } catch { try { inpBusca.focus(); } catch {} }
      }
    }
  } catch (e) {
    pronta = true; if (tEsq) clearTimeout(tEsq);
    if (minha !== navSeq) return;
    console.error(e);
    tela.innerHTML = `<div class="card"><p>Erro ao abrir a tela.</p><p class="mudo">${esc(String(e.message || e))}</p></div>`;
  }
}

// ---------- Service worker com aviso de atualização ----------
function registrarSW() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  // Versão nova: o SW novo ESPERA. A página só pede 'pular-espera' quando é seguro (nada em andamento,
  // fora dos 10 s após voltar da câmera) ou quando a pessoa toca na faixa "Nova versão".
  const tinhaControle = !!navigator.serviceWorker.controller;
  let esperando = null, aplicando = false, oculto = 0;
  const estadoTela = async (voltouHaMs) => {
    const { podeRecarregar } = await import('./rascunhos.js');
    const { formularioSujo } = await import('./ui.js');
    const a = document.activeElement;
    const treinoEmCurso = () => { try { return !!localStorage.getItem('treinoAtivo'); } catch { return false; } };
    const treinoAtivo = treinoEmCurso();
    return podeRecarregar({
      folhaAberta: !$('#folha').hidden,
      focoEmCampo: !!a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable),
      treinoAtivo, formularioSujo: formularioSujo(), voltouHaMs,
    });
  };
  const aplicar = () => { if (esperando && !aplicando) { aplicando = true; esperando.postMessage('pular-espera'); } };
  const faixa = () => {
    if ($('#faixa-atualizar')) return;
    const b = document.createElement('button');
    b.id = 'faixa-atualizar'; b.type = 'button';
    b.textContent = 'Nova versão, toque para atualizar';
    b.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(76px + env(safe-area-inset-bottom,0px));z-index:60;min-height:44px;padding:0 18px;border-radius:22px;border:0;background:#4a4a55;color:#fff;font:inherit;font-size:.9rem;box-shadow:0 2px 10px rgba(0,0,0,.25)';
    b.onclick = () => { b.remove(); aplicar(); };
    document.body.appendChild(b);
  };
  const novaVersao = (w) => {
    if (!tinhaControle || !w) return;
    esperando = w;
    faixa();                                           // discreta; só recarrega quando tocada (ou na reabertura, se livre)
  };
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    if (reg.waiting) novaVersao(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed') novaVersao(w); });
    });
    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState === 'hidden') { oculto = Date.now(); return; }
      reg.update().catch(() => {});
      // reaberto depois de um bom tempo (não é viagem à câmera) e tela livre: aplica sozinho
      if (esperando && oculto && Date.now() - oculto >= 120000 && await estadoTela(Infinity)) aplicar();
      oculto = 0;
    });
  }).catch((e) => console.warn('SW não registrado', e));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!tinhaControle || !aplicando) return;          // só recarrega se a própria página pediu
    try { sessionStorage.setItem('atualizado', '1'); } catch {}
    location.reload();
  });
  try {
    if (sessionStorage.getItem('atualizado')) { sessionStorage.removeItem('atualizado'); aviso('App atualizado'); }
    if (sessionStorage.getItem('importado')) { sessionStorage.removeItem('importado'); aviso('Backup importado com sucesso'); }
  } catch {}
}

// ---------- Início ----------
async function iniciar() {
  try {
    const db = await iniciarDB();
    if (db.tipo !== 'indexeddb') aviso(db.tipo === 'memoria'
      ? 'Armazenamento indisponível: os dados não serão salvos.' : 'Usando armazenamento reduzido (localStorage).', { ms: 8000 });
  } catch (e) {
    console.error(e);
    aviso('Erro ao abrir o banco de dados.');
  }
  await carregarEstado();
  aplicarCores(estado.config.cores);
  aplicarTema(estado.config.tema);
  window.addEventListener('offline', () => aviso('Sem internet: tudo funciona, exceto a consulta ao Open Food Facts.', { ms: 5000 }));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => aplicarTema(estado.config.tema));
  // "+" / "Adicionar" da barra: segurar ou arrastar para cima abre as ações rápidas (alimento, água, peso, foto, etc.)
  const fabEl = $('.nav a[data-rota="adicionar"], .nav a.fab');
  if (fabEl) import('./views/acoes.js').then((m) => m.ligarBotaoMais(fabEl)).catch(() => {});
  // "Organizar" no fim de cada tela (ordem e visibilidade dos blocos)
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-organizar]');
    if (b) folhaOrganizar(b.dataset.organizar, navegar);
  });
  // campo numérico focado já vem com o número todo selecionado: digitar substitui o valor
  // (o toque que deu o foco às vezes reposiciona o cursor depois: seleciona de novo nesse clique)
  const NUM = 'input[inputmode=decimal], input[inputmode=numeric]';
  let focoEm = 0;
  document.addEventListener('focusin', (e) => {
    const inp = e.target;
    if (!inp.matches?.(NUM)) return;
    focoEm = Date.now();
    setTimeout(() => { try { inp.select(); } catch {} }, 0);
  });
  document.addEventListener('click', (e) => {
    if (e.target.matches?.(NUM) && Date.now() - focoEm < 600) { try { e.target.select(); } catch {} }
  });
  // app aberto em segundo plano de um dia para o outro: o diário passa para o novo "hoje"
  let hojeAntes = chaveData();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const hoje = chaveData();
    if (hoje === hojeAntes) return;
    if (estado.dataAtual === hojeAntes) estado.dataAtual = hoje;
    hojeAntes = hoje;
    if ((location.hash.slice(1) || 'diario').startsWith('diario')) navegar();
  });
  if (exigeLogin(clientId(), lerSessaoAuth())) {
    renderTelaLogin($('#tela'), clientId(), async ({ accessToken } = {}) => {
      if (accessToken) {
        try {
          await puxarSeMaisNovo({ forcar: true, tokenExplicito: accessToken, aoAtualizar: aoAtualizarRemoto });
        } catch (err) {
          console.warn('Sync Drive inicial:', err?.message || err);
        }
      }
      await iniciarAppPosAuth();
    });
    registrarSW();
    return;
  }
  await iniciarAppPosAuth();
}

let syncListenersLigados = false;
let timerIntervaloSync = null;

// Com Worker + sessão, o sync novo (WebSocket, js/sync.js) é o meio de sincronizar e o Drive vira só backup diário.
// Sem sessão do Worker o app tenta obtê-la sozinho (token do Drive -> autenticarWorker); o Drive antigo é só reserva.
let modoNovo = false;

/** Estado do indicador (menu lateral no PC e bolinha no topo no celular): mesma regra pura, corDaBolinha. */
function atualizarIndicadorSync() {
  const r = corDaBolinha(syncInstancia()?.estado?.(), modoNovo && syncInstancia() ? 'novo' : 'antigo', navigator.onLine !== false);
  for (const btn of $$('#btn-sync-nav, #btn-sync-dot')) {
    btn.dataset.status = r.status;
    btn.setAttribute('aria-label', r.txt);
  }
  const t = $('#nav-sync-txt');
  if (t) t.textContent = r.txt;
}
let redesenhoPendente = false;
const campoComFoco = () => { const a = document.activeElement; return !!a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName); };
document.addEventListener('focusout', () => setTimeout(() => {
  if (redesenhoPendente && !campoComFoco() && $('#folha')?.hidden) { redesenhoPendente = false; navegar(); }
}, 300));

async function aoAtualizarRemoto() {
  limparEquivalentesCache();
  await carregarEstado();
  if (modoNovo) { try { localStorage.setItem('alteradoEm', String(Date.now())); } catch {} }   // o backup diário do Drive enxerga a novidade
  const temTreino = (() => { try { return !!localStorage.getItem('treinoAtivo'); } catch { return false; } })();
  if (temTreino) return;                                   // nunca atrapalha o treino em andamento
  if (!$('#folha')?.hidden || campoComFoco()) { redesenhoPendente = true; return; }   // redesenha depois de fechar a folha / sair do campo
  await navegar();
  if (!modoNovo) aviso('Sincronizado com o Google Drive.');
}

// ---------- Sync novo: ligação com o Drive (migração e backup diário) ----------
/** Uma mesclagem com o backup do Drive antes da primeira subida (nada que só estava lá se perde). */
async function mesclarComDrive() {
  if (!estadoDrive().conectado) return;
  let cancelado = false;
  const trabalho = (async () => {
    const token = await obterToken();
    if (!token) return;
    const { obj } = await baixarBackup(token);
    if (cancelado) return;
    await importar(mesclarBackup(await montarBackup(false), obj), { preservarTreinoAtivo: true });
  })();
  trabalho.catch(() => {});
  // 15 s no máximo: se o Drive demorar, segue sem ele (a mesclagem acontece na próxima vez)
  await Promise.race([trabalho, new Promise((ok) => setTimeout(() => { cancelado = true; ok(); }, 15000))]);
}

/** No modo novo o Drive guarda cópia automática em segundo plano sempre que houver token válido (sem exigir clique manual). */
async function backupDiarioDrive() {
  try {
    const st = estadoDrive();
    const alterado = Number(localStorage.getItem('alteradoEm')) || 0;
    const minMs = tokenValido() ? 60 * 60000 : undefined;   // com token ativo, atualiza a cada 1h antes de vencer
    if (!backupDevido(st, alterado, Date.now(), minMs)) return;
    const token = await obterToken();
    if (token) await enviarBackup(token);
  } catch (e) { console.warn('Backup diário no Drive:', e?.message || e); }
}

let obtendoSessao = null, ultimaTentativaSessao = 0;
/**
 * Obtém a sessão do Worker sozinho (token do Drive -> autenticarWorker) e liga o sync novo.
 * `interativo` só em toque do usuário (pode abrir o login do Google). Devolve true se o sync novo ficou ligado.
 */
function garantirSessaoWorker({ interativo = false } = {}) {
  if (obtendoSessao) return obtendoSessao;
  ultimaTentativaSessao = Date.now();
  obtendoSessao = (async () => {
    const token = tokenValido() || await obterToken({ interativo });
    if (!token) return false;
    await autenticarWorker({ accessToken: token });
    if (!syncNovoDisponivel()) return false;
    if (!modoNovo) ligarSyncNovo();
    atualizarIndicadorSync();
    return true;
  })().finally(() => { obtendoSessao = null; });
  return obtendoSessao;
}

/** Ao abrir / voltar ao primeiro plano / ficar online: renova a sessão se faltar ou estiver para vencer (no máximo 1 tentativa por minuto). */
async function tentarSessaoSozinho() {
  if (!precisaSessaoWorker({ url: lerWorkerUrl(), sessao: lerSessaoWorker(), agora: Date.now(), loginFeito: !!lerSessaoAuth() })) return;
  if (Date.now() - ultimaTentativaSessao < 60000) return;
  try { if (await garantirSessaoWorker()) return; } catch (e) { console.warn('sessão do Worker:', e?.message || e); }
  // reserva: sem como obter a sessão, o Drive antigo ainda traz o que o outro aparelho enviou
  if (!modoNovo && tokenValido()) puxarSeMaisNovo({ aoAtualizar: aoAtualizarRemoto }).catch(() => {});
}

/** Toque no indicador: sempre faz algo e mostra o resultado. */
async function aoTocarSync() {
  try {
    const s = modoNovo ? syncInstancia() : null;
    if (s) {
      aviso('Sincronizando…', { ms: 1500 });
      await s.sincronizarAgora();
      atualizarIndicadorSync();
      const n = s.estado();
      aviso(n.estado === 'ok' ? 'Tudo sincronizado.' : corDaBolinha(n, 'novo').txt, { ms: 4000 });
      return;
    }
    aviso('Conectando ao servidor…', { ms: 2500 });
    if (await garantirSessaoWorker({ interativo: true })) aviso('Conectado. Sincronizando…', { ms: 3000 });
    else aviso('Não foi possível conectar: entre com o Google de novo.', { ms: 6000 });
  } catch (e) {
    atualizarIndicadorSync();
    aviso(e?.message || 'Não foi possível sincronizar.', { ms: 6000 });
  }
}

/** Toque curto sincroniza; toque longo (0,6 s) abre os detalhes. */
function ligarToqueSync(btn) {
  let timer = null, longo = false;
  const cancelar = () => { clearTimeout(timer); timer = null; };
  btn.onpointerdown = () => { longo = false; cancelar(); timer = setTimeout(() => { longo = true; if (modoNovo) abrirDetalhesSync(); }, 600); };
  btn.onpointerup = btn.onpointerleave = btn.onpointercancel = cancelar;
  btn.oncontextmenu = (ev) => ev.preventDefault();
  btn.onclick = () => { if (longo) { longo = false; return; } aoTocarSync(); };
}

let timerBackupDiario = null;
function ligarSyncNovo() {
  modoNovo = true;
  iniciarSyncReal({
    db: bancoDados, aoAtualizar: aoAtualizarRemoto, aoEstado: atualizarIndicadorSync, mesclarDrive: mesclarComDrive,
    aoIndisponivel: () => {                                // 503: volta para o sync antigo do Drive
      modoNovo = false; atualizarIndicadorSync();
      puxarSeMaisNovo({ aoAtualizar: aoAtualizarRemoto, forcar: true }).catch(() => {});
    },
  });
  if (!timerBackupDiario) {
    setTimeout(backupDiarioDrive, 20000);
    timerBackupDiario = setInterval(() => { if (document.visibilityState === 'visible') backupDiarioDrive(); }, 30 * 60000);
  }
}

function aquecerAppEmOcioso() {
  const ocioso = window.requestIdleCallback || ((f) => setTimeout(f, 1500));
  ocioso(() => {
    // espelho em memória das stores usadas pelas abas: a 1ª troca já lê da memória (v47)
    bancoDados.aquecer?.(['kv', 'diary', 'water', 'weights', 'workouts', 'routines', 'skinfolds', 'circumferences', 'pantry', 'customFoods', 'recipes', 'evaluations']);
    for (const r of ['adicionar', 'treino']) {
      carregarModulo(r).catch(() => {});
    }
  });
  // Aquecimento de cache offline e base TACO só depois de a abertura estar livre (sem disputar CPU/rede).
  setTimeout(() => {
    if (document.visibilityState !== 'visible') return;
    try { navigator.serviceWorker?.controller?.postMessage('aquecer-cache'); } catch {}
    carregarBase().catch(() => {});
  }, 10000);
}

const lerTreinoAtivoLS = () => { try { return JSON.parse(localStorage.getItem('treinoAtivo') || 'null'); } catch { return null; } };
const fmtHHMM = (ms) => {
  const d = new Date(Number(ms) || Date.now());
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
let ultimoAvisoEsquecidoId = '';

function atualizarIndicadorTreino() {
  const ativo = lerTreinoAtivoLS();
  const tem = !!ativo;
  const dot = $('#nav-dot-treino');
  if (dot) dot.hidden = !tem;
  document.title = tem ? '• Treino em andamento' : 'Dieta';
}

function verificarTreinoEsquecido() {
  const ativo = lerTreinoAtivoLS();
  if (!ativo) return;
  const sug = calcularFimSugerido(ativo, Date.now());
  if (!sug.esquecido) return;
  if (!$('#folha')?.hidden) return;
  const chaveAviso = `${ativo.id}:${sug.ultimaAtividadeMs}`;
  if (ultimoAvisoEsquecidoId === chaveAviso) return;
  ultimoAvisoEsquecidoId = chaveAviso;
  const hora = fmtHHMM(sug.fimMs);
  const p = abrirFolha('Você terminou o treino?', `
    <p class="mudo" style="margin-top:0">O treino <b>${esc(ativo.nome || 'Treino')}</b> está aberto há mais de 30 minutos sem atividade.</p>
    <button type="button" class="tr-btn-largo forte" style="margin-bottom:8px" data-esquecido-concluir>Concluir (terminou às ${hora})</button>
    <button type="button" class="tr-btn-largo" data-esquecido-continuar>Continuar treino</button>`);
  $('[data-esquecido-concluir]', p).onclick = () => {
    fecharFolha();
    location.hash = `#treino?concluir=1&fim=${sug.fimMs}`;
  };
  $('[data-esquecido-continuar]', p).onclick = () => {
    fecharFolha();
    if (!location.hash.startsWith('#treino')) location.hash = '#treino';
  };
}

function notificarTreinoEsquecidoSePermitido() {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const ativo = lerTreinoAtivoLS();
  if (!ativo) return;
  const sug = calcularFimSugerido(ativo, Date.now());
  if (!sug.esquecido) return;
  const hora = fmtHHMM(sug.fimMs);
  navigator.serviceWorker?.ready?.then((reg) => reg.showNotification('Você terminou o treino?', {
    body: `${ativo.nome || 'Treino'} sem atividade há mais de 30 min. Toque para concluir (≈${hora}).`,
    tag: 'treino-esquecido',
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    data: { url: `./#treino?concluir=1&fim=${sug.fimMs}` },
  })).catch(() => {});
}

async function aplicarFixDuracao20261219() {
  try {
    const ja = await db.get('kv', CHAVE_FIX_DURACAO_2026_12_19);
    if (ja) return;
    const ws = await db.getAll('workouts');
    const corrigidos = corrigirDuracaoDataAlvo(ws, '2026-12-19');
    for (const w of corrigidos) {
      await db.put('workouts', w.id, w);
    }
    await db.put('kv', CHAVE_FIX_DURACAO_2026_12_19, { em: Date.now(), corrigidos: corrigidos.length });
  } catch (e) { console.warn('fix-duracao-2026-12-19', e); }
}

// v48: se o app recarregou com uma folha aberta (quantidade, ler rótulo), carrega a tela dona dela e reabre com o rascunho.
const DONOS_FOLHA = { 'folha-rotulo': () => import('./views/foto-ia.js'), 'folha-quantidade': () => import('./views/quantidade.js') };
async function reabrirFolhaAposRecarga() {
  try {
    const p = await rascunhoPendente();
    const dono = p?.id && Object.entries(DONOS_FOLHA).find(([pref]) => String(p.id).startsWith(pref));
    if (!dono) return;
    await dono[1]();
    await reabrirPendente();
  } catch (e) { console.warn('reabrir folha', e); }
}

function ligarAtalhoAbasDesktop() {
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
    if (!window.matchMedia('(min-width: 960px)').matches) return;
    const nav = $('.nav');
    if (!nav || nav.hidden) return;
    if ($('#folha') && !$('#folha').hidden) return;
    if (document.querySelector('dialog[open]')) return;
    const ativo = document.activeElement;
    if (ativo) {
      const editavel = /^(INPUT|TEXTAREA|SELECT)$/.test(ativo.tagName) || ativo.isContentEditable;
      const buscaVazia = ativo.id === 'q' && !ativo.value;
      const emFormulario = !!ativo.closest?.('form');
      if ((editavel || emFormulario) && !buscaVazia) return;
    }
    const links = $$('.nav a[data-rota]').filter((a) => !a.hidden && a.offsetParent !== null);
    if (links.length < 2) return;
    const rotaAtual = location.hash.slice(1).split('?')[0] || 'diario';
    const abaAtual = ABA_DA_ROTA[rotaAtual] || rotaAtual;
    const idx = links.findIndex((a) => a.dataset.rota === abaAtual);
    const passo = e.shiftKey ? -1 : 1;
    const prox = idx < 0 ? 0 : (idx + passo + links.length) % links.length;
    const proxRota = links[prox]?.dataset.rota;
    if (!proxRota) return;
    e.preventDefault();
    if (ativo?.id === 'q') ativo.blur();
    location.hash = '#' + proxRota;
  });
}

async function iniciarAppPosAuth() {
  window.removeEventListener('hashchange', navegar);
  window.addEventListener('hashchange', navegar);
  window.addEventListener('ponte-motor', (e) => aviso(e.detail, { ms: 5000 }));
  await aplicarFixDuracao20261219();
  await navegar();
  reabrirFolhaAposRecarga();
  registrarSW();
  atualizarIndicadorSync();
  atualizarIndicadorTreino();
  setTimeout(verificarTreinoEsquecido, 400);

  if (!syncListenersLigados) {
    syncListenersLigados = true;
    window.addEventListener('dieta-mudou', () => { if (!modoNovo) agendarPush(); });
    window.addEventListener('dieta-sync-status', atualizarIndicadorSync);
    window.addEventListener('dieta-treino-ativo', atualizarIndicadorTreino);
    window.addEventListener('focus', () => { if (!modoNovo) tentarSessaoSozinho(); });
    window.addEventListener('online', () => { atualizarIndicadorSync(); tentarSessaoSozinho(); });
    window.addEventListener('offline', atualizarIndicadorSync);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        atualizarIndicadorTreino();
        verificarTreinoEsquecido();
        tentarSessaoSozinho();                                 // modo novo: só renova se a sessão estiver vencendo
      } else {
        notificarTreinoEsquecidoSePermitido();
        if (!modoNovo && tokenValido()) puxarSeMaisNovo({ aoAtualizar: aoAtualizarRemoto, forcar: true }).catch(() => {});
      }
    });
    for (const btnSync of $$('#btn-sync-nav, #btn-sync-dot')) ligarToqueSync(btnSync);
    ligarAtalhoAbasDesktop();
  }
  // Checa novidades do outro aparelho logo após abrir (sem disputar CPU com a primeira pintura)
  if (syncNovoDisponivel()) ligarSyncNovo();
  else setTimeout(() => puxarSeMaisNovo({ aoAtualizar: aoAtualizarRemoto, forcar: true }).catch(() => {}), 1800);
  // Aquecimento em segundo plano (SW + módulos + base TACO) para deixar toda troca de aba instantânea
  aquecerAppEmOcioso();
  // cópia automática local do dia (Configurações › Cópias automáticas), quando o celular estiver ocioso
  (window.requestIdleCallback || ((f) => setTimeout(f, 4000)))(() => import('./instantaneos.js')
    .then((m) => m.talvezCopiaDoDia({ temDados: !!estado.perfil })).catch((e) => console.warn('cópia do dia', e)));
}

iniciar();
