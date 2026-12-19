// auth.js — controle de acesso opcional via Google Identity Services com allowlist por hash SHA-256.
// Nenhum e-mail é armazenado em texto puro no repositório público.
// Ativa automaticamente assim que um Client ID OAuth for salvo em Ajustes › Backup no Google Drive.

export const SALT_AUTH = 'dieta-auth-v1:';
export const HASHES_AUTORIZADOS = [
  '8da5de73979aaf963331499e86f5f2d6bac40cd119791c38e0a59302a42ad676',
  'e64048639582296b4ea15c0523a99389dab03e54b317d066a561728dc45a9e9c',
];
const CHAVE_SESSAO = 'dietaAuth';
const ESCOPO_LOGIN = 'openid email profile';

/** Calcula SHA-256 hexadecimal de (sal + email normalizado). Pura e compatível com browser e Node. */
export async function hashEmail(email) {
  const norm = String(email || '').trim().toLowerCase();
  if (!norm) return '';
  const data = new TextEncoder().encode(SALT_AUTH + norm);
  const buf = await globalThis.crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Confere se o e-mail pertence à lista autorizada (comparação por hash SHA-256 com sal). */
export async function emailAutorizado(email) {
  const h = await hashEmail(email);
  return !!h && HASHES_AUTORIZADOS.includes(h);
}

/** Determina se o app deve exibir a tela de login na abertura. */
export function exigeLogin(clientId, sessao) {
  const cid = String(clientId || '').trim();
  if (!cid) return false; // sem Client ID configurado, não tranca o app antes do setup
  return !(sessao && sessao.autorizado === true && HASHES_AUTORIZADOS.includes(sessao.hash));
}

export function lerSessaoAuth() {
  try {
    const s = JSON.parse(localStorage.getItem(CHAVE_SESSAO) || 'null');
    if (!s || s.autorizado !== true || !HASHES_AUTORIZADOS.includes(s.hash)) return null;
    return s;
  } catch { return null; }
}

export function salvarSessaoAuth(sessao) {
  try {
    if (sessao) localStorage.setItem(CHAVE_SESSAO, JSON.stringify(sessao));
    else localStorage.removeItem(CHAVE_SESSAO);
  } catch {}
}

export function sairConta() {
  salvarSessaoAuth(null);
}

let gisPromise = null;
function carregarGIS() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return (gisPromise ||= new Promise((ok, erro) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = ok;
    s.onerror = () => {
      gisPromise = null;
      erro(new Error('Não foi possível carregar o login do Google. Verifique sua conexão.'));
    };
    document.head.appendChild(s);
  }));
}

/** Executa fluxo OAuth2 do Google e valida o e-mail pela allowlist SHA-256. */
export async function entrarComGoogle(clientId) {
  if (!clientId) throw new Error('Client ID OAuth não configurado.');
  await carregarGIS();
  const accessToken = await new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: ESCOPO_LOGIN,
      callback: (resp) => {
        if (resp?.error) reject(new Error(resp.error_description || 'Login cancelado.'));
        else if (resp?.access_token) resolve(resp.access_token);
        else reject(new Error('Resposta inválida do Google.'));
      },
      error_callback: () => reject(new Error('Login do Google cancelado ou bloqueado.')),
    });
    client.requestAccessToken({ prompt: 'select_account' });
  });

  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error('Não foi possível validar sua conta Google.');
  const info = await res.json();
  const email = String(info?.email || '').trim().toLowerCase();
  if (!info?.email_verified || !email) {
    throw new Error('E-mail Google não verificado.');
  }
  const h = await hashEmail(email);
  if (!HASHES_AUTORIZADOS.includes(h)) {
    throw new Error('Esta conta Google não está autorizada a acessar o app.');
  }
  const sessao = {
    autorizado: true,
    hash: h,
    nome: String(info.given_name || info.name || 'Conta autorizada').slice(0, 60),
    foto: typeof info.picture === 'string' && info.picture.startsWith('https://') ? info.picture : '',
    em: Date.now(),
  };
  salvarSessaoAuth(sessao);
  return sessao;
}

/** Tela de bloqueio limpa estilo Hevy OLED. */
export function renderTelaLogin(el, clientId, aoEntrar) {
  const topo = document.getElementById('topo');
  if (topo) topo.innerHTML = '';
  const nav = document.querySelector('.nav');
  if (nav) nav.hidden = true;

  el.innerHTML = `<div style="min-height:82vh;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:18px;padding:24px 16px">
    <img src="icons/icon-192.png" width="84" height="84" alt="Dieta" style="border-radius:20px;box-shadow:0 8px 28px rgb(0 0 0 / .45)">
    <div>
      <h1 style="font-size:2rem;margin:0 0 6px;letter-spacing:-.02em">Dieta</h1>
      <p class="mudo" style="margin:0;max-width:290px">Acesso pessoal restrito às contas Google autorizadas.</p>
    </div>
    <button type="button" class="btn prim" id="btn-google-login" style="min-width:240px;min-height:50px">
      Entrar com Google
    </button>
    <p id="login-erro" class="erro" style="margin:0;max-width:300px"></p>
    <p class="mudo" style="font-size:12px;margin:8px 0 0;max-width:290px">Após o primeiro login, seus dados ficam liberados offline neste aparelho.</p>
  </div>`;

  const btn = el.querySelector('#btn-google-login');
  const errEl = el.querySelector('#login-erro');
  btn.onclick = async () => {
    btn.disabled = true;
    errEl.textContent = '';
    try {
      await entrarComGoogle(clientId);
      aoEntrar?.();
    } catch (e) {
      errEl.textContent = e?.message || 'Não foi possível entrar.';
      btn.disabled = false;
    }
  };
}
