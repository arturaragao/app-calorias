// worker-cli.js — cliente opcional do Worker Cloudflare (dieta-api).
// Guarda apenas o endereço público do Worker e o sessionToken HMAC emitido após login Google.

const URL_LS = 'dietaWorkerUrl';
const SESSAO_LS = 'dietaWorkerSessao';
export const WORKER_URL_PADRAO = 'https://dieta-api.artur123452010.workers.dev';

const ls = (k, v) => {
  try {
    if (v === undefined) return localStorage.getItem(k) || '';
    if (v) localStorage.setItem(k, v);
    else localStorage.removeItem(k);
  } catch { return ''; }
};

export const lerWorkerUrl = () => {
  const salvo = ls(URL_LS).trim();
  if (salvo === 'off') return '';
  return (salvo || WORKER_URL_PADRAO).replace(/\/+$/, '');
};
export const workerUrlValida = (url) => {
  const limpa = String(url || '').trim();
  if (/^https:\/\//i.test(limpa)) return true;
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(limpa);
};

export const salvarWorkerUrl = (url) => {
  const limpa = String(url || '').trim().replace(/\/+$/, '');
  if (!limpa) { ls(URL_LS, 'off'); ls(SESSAO_LS, ''); return; }
  ls(URL_LS, workerUrlValida(limpa) ? limpa : '');
};

export function lerSessaoWorker() {
  try {
    const s = JSON.parse(ls(SESSAO_LS) || 'null');
    return s && s.token && s.exp > Date.now() ? s : null;
  } catch { return null; }
}

export function salvarSessaoWorker(token, exp) {
  ls(SESSAO_LS, token ? JSON.stringify({ token, exp }) : '');
}

export async function testarWorker() {
  const url = lerWorkerUrl();
  if (!url) throw new Error('Informe o endereço do Worker Cloudflare.');
  const r = await fetch(`${url}/health`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(`Worker respondeu HTTP ${r.status}`);
  return j;
}

export async function autenticarWorker({ accessToken, idToken }) {
  const url = lerWorkerUrl();
  if (!url) return null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);          // a primeira sincronização nunca fica pendurada
  let r;
  try {
    r = await fetch(`${url}/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken, idToken }),
      signal: ctl.signal,
    });
  } catch (e) {
    throw new Error(e?.name === 'AbortError' ? 'O servidor demorou demais para responder (15 s).' : (e?.message || 'Sem conexão com o servidor.'));
  } finally { clearTimeout(timer); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.sessionToken) throw new Error(j.erro || 'Falha ao autenticar no Worker.');
  salvarSessaoWorker(j.sessionToken, j.exp);
  return j;
}

export async function renovarDrivePeloWorkerDetalhado() {
  const url = lerWorkerUrl();
  const ses = lerSessaoWorker();
  if (!url) return { ok: false, status: 0, erro: 'Servidor de backup não configurado.' };
  if (!ses) return { ok: false, status: 0, erro: 'Sessão do servidor não está ativa neste aparelho.' };
  let r;
  try {
    r = await fetch(`${url}/drive/token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ses.token}` },
    });
  } catch (e) {
    return { ok: false, status: 0, erro: e?.message || 'Sem conexão com o servidor.' };
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j?.access_token) {
    return { ok: false, status: r.status, erro: j?.erro || `Falha ao renovar acesso ao Drive (HTTP ${r.status}).` };
  }
  return { ok: true, token: { t: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 } };
}

export async function renovarDrivePeloWorker() {
  const res = await renovarDrivePeloWorkerDetalhado();
  return res.ok ? res.token : null;
}

export async function chamarGeminiPeloWorker(modelo, payload, { timeoutMs = 28000 } = {}) {
  const url = lerWorkerUrl();
  const ses = lerSessaoWorker();
  if (!url || !ses) return null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let r;
  try {
    r = await fetch(`${url}/ia/gemini`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ses.token}` },
      body: JSON.stringify({ modelo, payload }),
      signal: ctl.signal,
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw new Error(`Tempo limite atingido (${Math.round(timeoutMs / 1000)} s).`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, json: j };
}
