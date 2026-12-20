// app.js — inicialização, roteamento por hash, tema e service worker.

import { iniciarDB, db, db as bancoDados } from './db.js';
import { estado, carregarEstado } from './state.js';
import { $, $$, aviso, abrirFolha, fecharFolha, esqueleto, esc } from './ui.js';
import { chaveData } from './utils.js';
import { clientId, agendarPush, puxarSeMaisNovo, sincronizarAgora, statusSync, horaUltimoSync, renovarNoClique, estadoDrive, backupDevido, obterToken, enviarBackup, baixarBackup } from './drive.js';
import { montarBackup, importar, mesclarBackup } from './backup.js';
import { syncNovoDisponivel, iniciarSyncReal, syncInstancia } from './sync-rede.js';
import { abrirDetalhesSync, rotuloSync } from './views/sync-ui.js';
import { carregarBase } from './foods.js';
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
  // Atualização automática: o SW novo assume sozinho (skipWaiting) e o app recarrega.
  // Procura versão nova ao abrir e sempre que o app volta ao primeiro plano.
  const tinhaControle = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    if (reg.waiting) reg.waiting.postMessage('pular-espera');
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch((e) => console.warn('SW não registrado', e));
  let recarregou = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!tinhaControle || recarregou) return;          // 1ª instalação não precisa recarregar
    recarregou = true;
    try { sessionStorage.setItem('atualizado', '1'); } catch {}
    // não interrompe uma folha aberta nem um treino em andamento: espera terminar
    const treinoEmCurso = () => { try { return !!localStorage.getItem('treinoAtivo'); } catch { return false; } };
    if (treinoEmCurso()) {
      aviso('Nova versão pronta — será aplicada ao concluir o treino.', { ms: 6000 });
      const esperarFim = () => (!treinoEmCurso() && $('#folha').hidden ? location.reload() : setTimeout(esperarFim, 4000));
      esperarFim();
      return;
    }
    const recarregar = () => ($('#folha').hidden && !treinoEmCurso() ? location.reload() : setTimeout(recarregar, 1500));
    recarregar();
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

const SYNC_ROTULO = {
  ok: 'Sincronizado',
  sincronizando: 'Sincronizando…',
  pendente: 'Pendente',
  expirado: 'Tocar p/ sync',
  offline: 'Offline',
};

// Com Worker + sessão, o sync novo (WebSocket, js/sync.js) é o meio de sincronizar e o Drive vira só backup diário.
// Sem Worker/sessão, ou se o servidor responder 503, vale o comportamento antigo do Drive.
let modoNovo = false;

function atualizarIndicadorSync() {
  const btn = $('#btn-sync-nav');
  if (!btn) return;
  if (modoNovo && syncInstancia()) {
    const r = rotuloSync(syncInstancia().estado());
    btn.dataset.status = r.status;
    const t = $('#nav-sync-txt');
    if (t) t.textContent = r.txt;
    return;
  }
  const st = statusSync();
  btn.dataset.status = st;
  const txt = $('#nav-sync-txt');
  if (!txt) return;
  const h = horaUltimoSync();
  txt.textContent = st === 'ok' && h ? `Sync · ${h}` : (SYNC_ROTULO[st] || 'Sync');
}

let redesenhoPendente = false;
const campoComFoco = () => { const a = document.activeElement; return !!a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName); };
document.addEventListener('focusout', () => setTimeout(() => {
  if (redesenhoPendente && !campoComFoco() && $('#folha')?.hidden) { redesenhoPendente = false; navegar(); }
}, 300));

async function aoAtualizarRemoto() {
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
  const token = await obterToken();
  if (!token) return;
  const { obj } = await baixarBackup(token);
  await importar(mesclarBackup(await montarBackup(false), obj), { preservarTreinoAtivo: true });
}

/** No modo novo o Drive guarda só uma cópia por dia (arquivo inteiro). */
async function backupDiarioDrive() {
  try {
    const alterado = Number(localStorage.getItem('alteradoEm')) || 0;
    if (!backupDevido(estadoDrive(), alterado, Date.now())) return;
    const token = await obterToken();
    if (token) await enviarBackup(token);
  } catch (e) { console.warn('Backup diário no Drive:', e?.message || e); }
}

function ligarSyncNovo() {
  modoNovo = true;
  iniciarSyncReal({
    db: bancoDados, aoAtualizar: aoAtualizarRemoto, aoEstado: atualizarIndicadorSync, mesclarDrive: mesclarComDrive,
    aoIndisponivel: () => {                                // 503: volta para o sync antigo do Drive
      modoNovo = false; atualizarIndicadorSync();
      puxarSeMaisNovo({ aoAtualizar: aoAtualizarRemoto, forcar: true }).catch(() => {});
    },
  });
  setTimeout(backupDiarioDrive, 20000);
  setInterval(() => { if (document.visibilityState === 'visible') backupDiarioDrive(); }, 30 * 60000);
}

function aquecerAppEmOcioso() {
  const ocioso = window.requestIdleCallback || ((f) => setTimeout(f, 1500));
  ocioso(() => {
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

async function iniciarAppPosAuth() {
  window.removeEventListener('hashchange', navegar);
  window.addEventListener('hashchange', navegar);
  await aplicarFixDuracao20261219();
  await navegar();
  registrarSW();
  atualizarIndicadorSync();
  atualizarIndicadorTreino();
  setTimeout(verificarTreinoEsquecido, 400);

  if (!syncListenersLigados) {
    syncListenersLigados = true;
    window.addEventListener('dieta-mudou', () => { if (!modoNovo) agendarPush(); });
    window.addEventListener('dieta-sync-status', atualizarIndicadorSync);
    window.addEventListener('dieta-treino-ativo', atualizarIndicadorTreino);
    window.addEventListener('focus', () => { if (!modoNovo) puxarSeMaisNovo({ aoAtualizar: aoAtualizarRemoto }).catch(() => {}); });
    window.addEventListener('online', () => {
      atualizarIndicadorSync();
      if (!modoNovo) puxarSeMaisNovo({ aoAtualizar: aoAtualizarRemoto, forcar: true }).catch(() => {});
    });
    window.addEventListener('offline', atualizarIndicadorSync);
    document.addEventListener('visibilitychange', () => {
      if (modoNovo) return;                                  // o sync novo cuida da visibilidade sozinho
      if (document.visibilityState === 'visible') {
        atualizarIndicadorTreino();
        verificarTreinoEsquecido();
        puxarSeMaisNovo({ aoAtualizar: aoAtualizarRemoto }).catch(() => {});
      } else {
        notificarTreinoEsquecidoSePermitido();
        puxarSeMaisNovo({ aoAtualizar: aoAtualizarRemoto, forcar: true }).catch(() => {});
      }
    });
    // Renovação silenciosa no próximo toque caso o token OAuth tenha expirado (padrão Rádio)
    document.addEventListener('click', () => {
      if (modoNovo) return;
      renovarNoClique({ aoAtualizar: aoAtualizarRemoto }).catch(() => {});
    }, { passive: true });
    const btnSync = $('#btn-sync-nav');
    if (btnSync) {
      btnSync.onclick = async () => {
        if (modoNovo) { abrirDetalhesSync(); return; }
        try {
          const r = await sincronizarAgora({ interativo: true, aoAtualizar: aoAtualizarRemoto });
          if (!r?.atualizado && !r?.semToken) aviso('Tudo sincronizado.');
        } catch (e) {
          aviso(e?.message || 'Não foi possível sincronizar.');
        }
      };
    }
    if (!timerIntervaloSync) {
      timerIntervaloSync = setInterval(() => {
        if (!modoNovo && document.visibilityState === 'visible' && navigator.onLine !== false) {
          puxarSeMaisNovo({ aoAtualizar: aoAtualizarRemoto }).catch(() => {});
        }
      }, 25000);
    }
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
