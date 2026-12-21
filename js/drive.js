// drive.js — backup automático no Google Drive do Artur (sem servidor).
// Login: Google Identity Services (token OAuth de ~1 h, só no navegador). Escopo drive.file: o app só
// enxerga os arquivos que ele mesmo criou. Um único arquivo é sobrescrito; o Drive guarda versões anteriores.
// Limite do Google para app sem servidor: o token não se renova sozinho em segundo plano. Por isso o envio
// é automático enquanto houver token válido e, quando vence, o Diário mostra "tocar para enviar" (1 toque/dia).

import { exportar, importar, montarBackup, mesclarBackup } from './backup.js';
import { lerSessaoAuth } from './auth.js';
import { lerWorkerUrl, lerSessaoWorker, renovarDrivePeloWorker, renovarDrivePeloWorkerDetalhado } from './worker-cli.js';

export const CLIENT_ID_PADRAO = '52135680165-osm3mvv6adf2id28e67u5s67rs1kf6js.apps.googleusercontent.com';   // mesmo ID OAuth público do Rádio/Pato (origem https://arturaragao.github.io)
export const NOME_ARQUIVO = 'app-calorias-backup.json';
const ESCOPO = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3/files', UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const LIMITE_MULTIPART = 4.5 * 1048576;
export const HORAS_ENTRE_BACKUPS = 20;      // compatibilidade com backupDevido()
export const INTERVALO_ALTERACAO_MS = 60 * 60000;   // após alterações: intervalo mínimo de ~1 h
export const INTERVALO_ABERTURA_MS = 24 * 3600000;  // ao abrir: envia se o último tiver mais de 24 h
export const LIMITE_AVISO_FALHA_MS = 24 * 3600000;  // aviso só aparece se falhar por mais de 24 h
const MIN_COM_TOKEN = 10 * 60000;           // modo legado: envia mudanças no máx. a cada 10 min

// ---------- Estado local (só deste aparelho; não vai no backup) ----------

const lerLS = (k, padrao) => { try { return JSON.parse(localStorage.getItem(k)) ?? padrao; } catch { return padrao; } };
const gravarLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
export const estadoDrive = () => ({
  conectado: false, auto: true, fotos: false, ultimo: 0, ultimoRemotoMs: 0, fileId: '', clientId: '',
  falhaDesde: 0, falhaMsg: '', falhaCodigo: '',
  ...lerLS('drive', {}),
});
export const salvarEstadoDrive = (mud) => gravarLS('drive', { ...estadoDrive(), ...mud });
export const clientId = () => estadoDrive().clientId || CLIENT_ID_PADRAO;
const alteradoEm = () => Number(lerLS('alteradoEm', 0)) || 0;

// ---------- Puras (testáveis) ----------

/** Backup pendente (regra clássica): conectado, automático, dados mudaram desde o último envio e já passou o intervalo. */
export function backupDevido(st, alterado, agora, minMs = HORAS_ENTRE_BACKUPS * 3600000) {
  return !!(st.conectado && st.auto && alterado > (st.ultimo || 0) && agora - (st.ultimo || 0) >= minMs);
}

/**
 * Regra nova de backup automático no Google Drive (sem precisar pedir login a cada vez):
 * - Depois de alterações ('alteracao'/'intervalo'): intervalo mínimo de ~1 h.
 * - Ao abrir o app ('abertura'): envia se o último backup tiver mais de 24 h (mesmo sem edição local),
 *   ou se houve alteração e já passou 1 h.
 */
export function deveFazerBackupAuto({
  st,
  alterado = 0,
  agora = Date.now(),
  motivo = 'alteracao',
  minAlteracaoMs = INTERVALO_ALTERACAO_MS,
  maxSemBackupMs = INTERVALO_ABERTURA_MS,
} = {}) {
  if (!st?.conectado || !st?.auto) return false;
  const ultimo = Number(st.ultimo) || 0;
  if (ultimo === 0) return motivo === 'abertura' || alterado > 0;
  const tempo = agora - ultimo;
  if (motivo === 'abertura') {
    return tempo >= maxSemBackupMs || (alterado > ultimo && tempo >= minAlteracaoMs);
  }
  return alterado > ultimo && tempo >= minAlteracaoMs;
}

/**
 * Só devolve aviso quando o backup estiver falhando há mais de 24 h,
 * com o motivo real e o que o usuário precisa fazer. Nunca mostra aviso "pendente".
 */
export function infoAvisoBackup(st, agora = Date.now(), limiteMs = LIMITE_AVISO_FALHA_MS) {
  if (!st?.conectado || !st?.auto) return null;
  const desde = Number(st.falhaDesde) || 0;
  if (!desde || agora - desde < limiteMs) return null;
  const horasFalha = Math.max(24, Math.floor((agora - desde) / 3600000));
  const codigo = String(st.falhaCodigo || '');
  const motivo = String(st.falhaMsg || 'Não foi possível enviar o backup ao Google Drive.');
  let acao = 'Toque aqui para tentar enviar novamente.';
  if (codigo === 'sem_rt') {
    acao = 'Abra Configurações › Conta Google e Backup e toque em Conectar ao Drive.';
  } else if (codigo === 'auth') {
    acao = 'Toque aqui para entrar com o Google e reconectar o Drive.';
  } else if (codigo === 'sem_sessao') {
    acao = 'Toque aqui ou na bolinha de sincronização para entrar novamente com o Google.';
  } else if (codigo === 'offline') {
    acao = 'Verifique sua internet; o app tentará enviar sozinho ao reconectar.';
  }
  return {
    desde,
    horasFalha,
    codigo,
    motivo,
    acao,
    mensagem: `Backup no Google Drive falhou há ${horasFalha} h: ${motivo} ${acao}`,
  };
}

/** Corpo multipart/related do upload do Drive (metadados JSON + conteúdo). */
export function montarMultipart(meta, conteudo, fronteira = 'calorias' + Math.random().toString(36).slice(2)) {
  const partes = [
    `--${fronteira}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
    `--${fronteira}\r\nContent-Type: application/json\r\n\r\n`, conteudo, `\r\n--${fronteira}--`,
  ];
  return { partes, tipo: `multipart/related; boundary=${fronteira}` };
}

// ---------- Token (Google Identity Services) ----------

let gisCarregando = null;
function carregarGIS() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return (gisCarregando ||= new Promise((ok, erro) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = ok; s.onerror = () => { gisCarregando = null; erro(new Error('Não foi possível carregar o login do Google (sem internet?).')); };
    document.head.appendChild(s);
  }));
}

export function tokenValido() {
  const t = lerLS('driveToken', null);
  return t && t.exp > Date.now() + 60000 ? t.t : null;
}

/** Pede um token. `interativo` = chamado por um toque (o Google abre uma janelinha que fecha sozinha se já autorizado). */
export async function obterToken({ interativo = false, consentir = false } = {}) {
  const val = tokenValido();
  if (val) return val;
  if (lerWorkerUrl() && lerSessaoWorker()) {
    try {
      const novo = await renovarDrivePeloWorker();
      if (novo?.t) { gravarLS('driveToken', novo); return novo.t; }
    } catch {}
  }
  if (!interativo) return null;
  const id = clientId();
  if (!id) throw new Error('Falta o ID do cliente do Google (Configurações › Backup no Google Drive).');
  await carregarGIS();
  const hintEmail = lerSessaoAuth()?.email || '';
  return new Promise((ok, erro) => {
    const cli = google.accounts.oauth2.initTokenClient({
      client_id: id, scope: ESCOPO, ...(hintEmail ? { hint: hintEmail } : {}),
      callback: (r) => {
        if (r.error || !r.access_token) return erro(new Error('Login do Google não concluído.'));
        if (!google.accounts.oauth2.hasGrantedAllScopes(r, ESCOPO)) return erro(new Error('Permita o acesso ao Drive para fazer o backup.'));
        gravarLS('driveToken', { t: r.access_token, exp: Date.now() + (Number(r.expires_in) || 3600) * 1000 });
        ok(r.access_token);
      },
      error_callback: (e) => erro(new Error(e?.type === 'popup_closed' ? 'Janela do Google fechada.' : 'Login do Google bloqueado ou cancelado.')),
    });
    cli.requestAccessToken({ prompt: consentir ? 'consent' : '' });
  });
}

export function desconectar() {
  const t = tokenValido();
  try { if (t && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(t, () => {}); } catch {}
  try { localStorage.removeItem('driveToken'); } catch {}
  salvarEstadoDrive({ conectado: false, fileId: '' });
}

// ---------- Drive ----------

async function req(url, opcoes, token) {
  const r = await fetch(url, { ...opcoes, headers: { Authorization: `Bearer ${token}`, ...(opcoes?.headers || {}) } });
  if (r.status === 401) { try { localStorage.removeItem('driveToken'); } catch {} throw new Error('Sessão do Google expirou. Toque de novo para enviar.'); }
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw Object.assign(new Error(`Drive: ${j?.error?.message || 'erro ' + r.status}`), { status: r.status }); }
  return r;
}

/** Arquivo de backup mais recente criado por este app ({ id, modifiedTime, size } ou null). */
export async function acharArquivo(token) {
  const q = encodeURIComponent(`name='${NOME_ARQUIVO}' and trashed=false`);
  const r = await req(`${API}?q=${q}&spaces=drive&orderBy=modifiedTime desc&fields=files(id,modifiedTime,size)`, {}, token);
  return (await r.json()).files?.[0] || null;
}

async function subir(token, blob, fileId) {
  const meta = fileId ? {} : { name: NOME_ARQUIVO, mimeType: 'application/json', description: 'Backup do app de calorias (substituído a cada envio; o Drive guarda versões).' };
  const metodo = fileId ? 'PATCH' : 'POST', base = fileId ? `${UPLOAD}/${fileId}` : UPLOAD;
  if (blob.size <= LIMITE_MULTIPART) {
    const { partes, tipo } = montarMultipart(meta, blob);
    const r = await req(`${base}?uploadType=multipart&fields=id,modifiedTime`, { method: metodo, headers: { 'Content-Type': tipo }, body: new Blob(partes) }, token);
    return r.json();
  }
  // arquivo grande (com fotos): upload "resumable" em uma única etapa
  const ini = await req(`${base}?uploadType=resumable&fields=id,modifiedTime`, { method: metodo,
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/json' }, body: JSON.stringify(meta) }, token);
  const destino = ini.headers.get('Location');
  if (!destino) throw new Error('Drive não liberou o envio do arquivo grande. Tente sem fotos.');
  const r = await fetch(destino, { method: 'PUT', body: blob });
  if (!r.ok) throw new Error('Falha ao enviar o arquivo grande ao Drive.');
  return r.json();
}

let enviando = null;
let timerPush = null;
let ultimoCheckMs = 0;
let sincronizandoAgora = false;
let verificadoNestaSessao = false;
let renovandoNoClique = false;
const PAUSA_RENOVAR_MS = 10 * 60000;

function notificarStatus() {
  try { if (typeof window !== 'undefined') window.dispatchEvent(new Event('dieta-sync-status')); } catch {}
}

/** Hora legível (HH:MM) da última sincronização real confirmada, ou ''. */
export function horaUltimoSync() {
  const ts = estadoDrive().ultimo || 0;
  if (!ts) return '';
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Estado atual da sincronização (só diz 'ok' após confirmação real do Drive nesta sessão). */
export function statusSync() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';
  if (sincronizandoAgora || enviando || renovandoNoClique) return 'sincronizando';
  if (!tokenValido()) return estadoDrive().conectado ? 'expirado' : 'pendente';
  if (alteradoEm() > (estadoDrive().ultimo || 0)) return 'pendente';
  return verificadoNestaSessao ? 'ok' : 'pendente';
}

/** Renovação silenciosa do token no próximo clique do usuário (mesma técnica do app Rádio). */
export async function renovarNoClique({ aoAtualizar = null } = {}) {
  if (tokenValido() || renovandoNoClique || !estadoDrive().conectado) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  const falhouEm = Number(lerLS('driveFalhouEm', 0)) || 0;
  if (Date.now() - falhouEm < PAUSA_RENOVAR_MS) return false;
  if (lerWorkerUrl() && lerSessaoWorker()) {
    renovandoNoClique = true;
    notificarStatus();
    try {
      const novo = await renovarDrivePeloWorker();
      if (novo?.t) {
        gravarLS('driveToken', novo);
        gravarLS('driveFalhouEm', 0);
        await puxarSeMaisNovo({ aoAtualizar, forcar: true, tokenExplicito: novo.t });
        return true;
      }
    } catch {} finally { renovandoNoClique = false; notificarStatus(); }
  }
  if (!window.google?.accounts?.oauth2) return false;
  renovandoNoClique = true;
  notificarStatus();
  try {
    const token = await obterToken({ interativo: true, consentir: false });
    if (!token) return false;
    gravarLS('driveFalhouEm', 0);
    await puxarSeMaisNovo({ aoAtualizar, forcar: true, tokenExplicito: token });
    return true;
  } catch {
    gravarLS('driveFalhouEm', Date.now());
    return false;
  } finally {
    renovandoNoClique = false;
    notificarStatus();
  }
}

/** Exporta tudo e envia ao Drive (sobrescreve o arquivo). Devolve o tamanho em bytes. */
export function enviarBackup(token) {
  return (enviando ||= (async () => {
    sincronizandoAgora = true;
    notificarStatus();
    try {
      const st = estadoDrive();
      const blob = await exportar(st.fotos);
      let res;
      try { res = await subir(token, blob, st.fileId || (await acharArquivo(token))?.id); }
      catch (e) { if (e.status !== 404 || !st.fileId) throw e; res = await subir(token, blob, null); }
      const remMs = Date.parse(res?.modifiedTime || '') || Date.now();
      verificadoNestaSessao = true;
      salvarEstadoDrive({
        fileId: res.id,
        ultimo: Date.now(),
        ultimoRemotoMs: remMs,
        conectado: true,
        falhaDesde: 0,
        falhaMsg: '',
        falhaCodigo: '',
      });
      return blob.size;
    } finally {
      enviando = null;
      sincronizandoAgora = false;
      notificarStatus();
    }
  })());
}

/** Agenda envio automático ~1,5 s após qualquer alteração local (debounce). */
export function agendarPush(delayMs = 1500) {
  clearTimeout(timerPush);
  if (!estadoDrive().auto) { notificarStatus(); return; }
  notificarStatus();
  timerPush = setTimeout(async () => {
    if (!estadoDrive().auto) return;
    const token = tokenValido();
    if (!token || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      notificarStatus();
      return;
    }
    try { await enviarBackup(token); } catch (e) { console.warn('Sync push:', e?.message || e); }
  }, delayMs);
}

/** Baixa e mescla alterações mais novas do Drive (ex.: feitas no celular ou no PC). */
export async function puxarSeMaisNovo({ aoAtualizar = null, forcar = false, tokenExplicito = null } = {}) {
  const agora = Date.now();
  if (!forcar && agora - ultimoCheckMs < 5000) return { atualizado: false };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { atualizado: false };
  const token = tokenExplicito || tokenValido();
  if (!token || enviando || sincronizandoAgora) return { atualizado: false };
  ultimoCheckMs = agora;
  sincronizandoAgora = true;
  notificarStatus();
  try {
    const arq = await acharArquivo(token);
    if (!arq) {
      if (alteradoEm() > (estadoDrive().ultimo || 0)) {
        sincronizandoAgora = false;
        await enviarBackup(token);
      }
      return { atualizado: false };
    }
    const remMs = Date.parse(arq.modifiedTime || '') || 0;
    const st = estadoDrive();
    const temLocalNovo = alteradoEm() > (st.ultimo || 0);
    if (remMs > (st.ultimoRemotoMs || 0) + 1000) {
      const r = await req(`${API}/${arq.id}?alt=media`, {}, token);
      const remotoObj = await r.json();
      if (temLocalNovo) {
        const localObj = await montarBackup(false);
        const mesclado = mesclarBackup(localObj, remotoObj);
        await importar(mesclado, { preservarTreinoAtivo: true });
        salvarEstadoDrive({ fileId: arq.id, ultimoRemotoMs: remMs, conectado: true });
        sincronizandoAgora = false;
        await enviarBackup(token);
      } else {
        await importar(remotoObj, { preservarTreinoAtivo: true });
        salvarEstadoDrive({ fileId: arq.id, ultimo: Date.now(), ultimoRemotoMs: remMs, conectado: true });
        try { localStorage.setItem('alteradoEm', String(Date.now() - 100)); } catch {}
      }
      verificadoNestaSessao = true;
      await aoAtualizar?.();
      return { atualizado: true };
    }
    if (temLocalNovo) {
      sincronizandoAgora = false;
      await enviarBackup(token);
      return { atualizado: false };
    }
    verificadoNestaSessao = true;
    return { atualizado: false };
  } catch (e) {
    console.warn('Sync pull:', e?.message || e);
    return { atualizado: false, erro: e?.message };
  } finally {
    sincronizandoAgora = false;
    notificarStatus();
  }
}

/** Disparo manual de 1 toque (renova token se vencido, puxa novidades e envia pendentes). */
export async function sincronizarAgora({ interativo = false, aoAtualizar = null } = {}) {
  const token = await obterToken({ interativo });
  if (!token) return { atualizado: false, semToken: true };
  return puxarSeMaisNovo({ aoAtualizar, forcar: true, tokenExplicito: token });
}

/** Baixa o backup do Drive (objeto JSON) e a data dele. */
export async function baixarBackup(token) {
  const arq = await acharArquivo(token);
  if (!arq) throw new Error('Nenhum backup deste app encontrado no seu Drive.');
  const r = await req(`${API}/${arq.id}?alt=media`, {}, token);
  return { obj: await r.json(), quando: arq.modifiedTime, id: arq.id };
}

// ---------- Automático ----------

let timerBackupAuto = null;

function registrarFalhaBackup(msg, codigo = '', agora = Date.now()) {
  const atual = estadoDrive();
  salvarEstadoDrive({
    falhaDesde: atual.falhaDesde > 0 ? atual.falhaDesde : agora,
    falhaMsg: String(msg || 'Erro desconhecido ao enviar backup.').slice(0, 200),
    falhaCodigo: codigo,
  });
}

/**
 * Executa o backup automático usando a sessão salva no Worker (sem pedir login a cada vez).
 * Registra o motivo real em caso de falha; o aviso no app só aparece após 24 h falhando.
 */
export async function executarBackupAuto({ motivo = 'intervalo' } = {}) {
  const st = estadoDrive();
  const agora = Date.now();
  if (!deveFazerBackupAuto({ st, alterado: alteradoEm(), agora, motivo })) return { ok: false, pulado: true };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    registrarFalhaBackup('Sem conexão com a internet.', 'offline', agora);
    return { ok: false, codigo: 'offline', erro: 'Sem conexão com a internet.' };
  }
  let token = tokenValido();
  if (!token) {
    if (!lerWorkerUrl() || !lerSessaoWorker()) {
      const msg = 'Sessão do servidor não está ativa neste aparelho.';
      registrarFalhaBackup(msg, 'sem_sessao', agora);
      return { ok: false, codigo: 'sem_sessao', erro: msg };
    }
    const ren = await renovarDrivePeloWorkerDetalhado();
    if (!ren.ok) {
      const codigo = ren.status === 404 ? 'sem_rt' : ren.status === 401 ? 'auth' : '';
      registrarFalhaBackup(ren.erro, codigo, agora);
      return { ok: false, codigo, erro: ren.erro };
    }
    gravarLS('driveToken', ren.token);
    token = ren.token.t;
  }
  try {
    const bytes = await enviarBackup(token);
    return { ok: true, bytes };
  } catch (e) {
    const msg = e?.message || 'Erro ao enviar backup para o Google Drive.';
    const codigo = e?.status === 401 || /expirou/i.test(msg) ? 'auth' : '';
    registrarFalhaBackup(msg, codigo, agora);
    return { ok: false, codigo, erro: msg };
  }
}

/** Agenda tentativa de backup automático após alterações locais (debounced, respeita intervalo mínimo de ~1 h). */
export function agendarBackupAuto(delayMs = 30000) {
  clearTimeout(timerBackupAuto);
  timerBackupAuto = setTimeout(() => {
    executarBackupAuto({ motivo: 'alteracao' }).catch((e) => console.warn('Backup automático no Drive:', e?.message || e));
  }, delayMs);
}

/** Envia em silêncio se há token válido e dados novos. Chamado ao abrir e ao sair do app (modo legado). */
export async function tentarAuto() {
  const st = estadoDrive(), token = tokenValido();
  if (!token || !navigator.onLine || !backupDevido(st, alteradoEm(), Date.now(), MIN_COM_TOKEN)) return false;
  try { await enviarBackup(token); return true; } catch (e) { console.warn('Backup automático no Drive falhou', e); return false; }
}

/** Mantido por compatibilidade: só sinaliza alerta quando o backup está falhando há mais de 24 h. */
export const pendenteToque = () => !!infoAvisoBackup(estadoDrive(), Date.now());
