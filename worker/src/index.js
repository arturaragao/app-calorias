// worker/src/index.js — Backend mínimo na Cloudflare para o app Dieta.
// - Valida login Google apenas para a lista privada env.ALLOWED_EMAILS (secret).
// - Guarda refresh_token do Google Drive por usuário no KV (fim do login a cada 1h).
// - Faz proxy da API do Gemini com UMA chave env.GEMINI_API_KEY (secret) compartilhada entre as contas autorizadas.

const ORIGENS_PERMITIDAS = [
  'https://arturaragao.github.io',
];
const MODELOS_PERMITIDOS = new Set([
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-3-flash-preview',
]);
const SESSAO_DIAS = 90;
const enc = new TextEncoder();

function origemPermitida(origin) {
  if (!origin) return ORIGENS_PERMITIDAS[0];
  if (ORIGENS_PERMITIDAS.includes(origin)) return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return '';
}

function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  const allow = origemPermitida(origin);
  return {
    ...(allow ? { 'Access-Control-Allow-Origin': allow, Vary: 'Origin' } : {}),
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
  };
}

function json(data, status, request) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(request) },
  });
}

function listaPermitidos(env) {
  return String(env.ALLOWED_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function b64url(bytes) {
  let str = '';
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function deB64url(str) {
  const pad = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(pad + '='.repeat((4 - (pad.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function assinarSessao(payload, secret) {
  const corpo = b64url(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(corpo));
  return `${corpo}.${b64url(new Uint8Array(sig))}`;
}

async function verificarSessao(token, secret) {
  if (!token || !secret || !token.includes('.')) return null;
  const [corpo, sigB64] = token.split('.');
  if (!corpo || !sigB64) return null;
  let sig;
  try { sig = deB64url(sigB64); } catch { return null; }
  const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), sig, enc.encode(corpo));
  if (!ok) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(deB64url(corpo)));
    if (!payload?.email || !(payload.exp > Date.now())) return null;
    return payload;
  } catch { return null; }
}

async function exigirSessao(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const s = await verificarSessao(token, env.SESSION_SECRET);
  if (!s) return null;
  if (!listaPermitidos(env).includes(s.email)) return null;
  return s;
}

async function validarGoogleToken({ idToken, accessToken }, env) {
  let info = null;
  if (idToken) {
    const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
    if (!r.ok) return null;
    info = await r.json();
    if (env.GOOGLE_CLIENT_ID && info.aud && info.aud !== env.GOOGLE_CLIENT_ID) return null;
  } else if (accessToken) {
    const r = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!r.ok) return null;
    info = await r.json();
  } else {
    return null;
  }
  const email = String(info?.email || '').trim().toLowerCase();
  if (!email || String(info?.email_verified) === 'false') return null;
  if (!listaPermitidos(env).includes(email)) return { proibido: true };
  return { email, nome: info.name || '', foto: info.picture || '' };
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(request) });
    const url = new URL(request.url);
    const rota = url.pathname;

    if (rota === '/health' && request.method === 'GET') {
      return json({
        ok: true,
        ia: !!env.GEMINI_API_KEY,
        drive: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.DIETA_KV),
      }, 200, request);
    }

    if (rota === '/auth/google' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const user = await validarGoogleToken(body, env);
      if (!user) return json({ erro: 'Token do Google inválido.' }, 401, request);
      if (user.proibido) return json({ erro: 'Conta não autorizada.' }, 403, request);
      const exp = Date.now() + SESSAO_DIAS * 86400000;
      const sessionToken = await assinarSessao({ email: user.email, exp }, env.SESSION_SECRET);
      return json({ ok: true, sessionToken, exp, nome: user.nome, foto: user.foto }, 200, request);
    }

    if (rota === '/drive/conectar' && request.method === 'POST') {
      const ses = await exigirSessao(request, env);
      if (!ses) return json({ erro: 'Sessão inválida.' }, 401, request);
      const { code, redirectUri = 'postmessage' } = await request.json().catch(() => ({}));
      if (!code) return json({ erro: 'Código OAuth ausente.' }, 400, request);
      const r = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: env.GOOGLE_CLIENT_ID,
          client_secret: env.GOOGLE_CLIENT_SECRET,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.access_token) return json({ erro: j.error_description || 'Falha ao trocar código OAuth.' }, 400, request);
      if (j.refresh_token && env.DIETA_KV) {
        await env.DIETA_KV.put(`rt:${ses.email}`, j.refresh_token);
      }
      return json({ ok: true, access_token: j.access_token, expires_in: j.expires_in || 3600, permanente: !!j.refresh_token }, 200, request);
    }

    if (rota === '/drive/token' && request.method === 'POST') {
      const ses = await exigirSessao(request, env);
      if (!ses) return json({ erro: 'Sessão inválida.' }, 401, request);
      const rt = env.DIETA_KV ? await env.DIETA_KV.get(`rt:${ses.email}`) : null;
      if (!rt) return json({ erro: 'Drive permanente ainda não conectado para esta conta.' }, 404, request);
      const r = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: env.GOOGLE_CLIENT_ID,
          client_secret: env.GOOGLE_CLIENT_SECRET,
          refresh_token: rt,
          grant_type: 'refresh_token',
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.access_token) return json({ erro: j.error_description || 'Falha ao renovar token do Drive.' }, 401, request);
      return json({ ok: true, access_token: j.access_token, expires_in: j.expires_in || 3600 }, 200, request);
    }

    if (rota === '/ia/gemini' && request.method === 'POST') {
      const ses = await exigirSessao(request, env);
      if (!ses) return json({ erro: 'Sessão inválida.' }, 401, request);
      if (!env.GEMINI_API_KEY) return json({ erro: 'Chave GEMINI_API_KEY não configurada no servidor.' }, 503, request);
      const { modelo = 'gemini-2.5-flash', payload } = await request.json().catch(() => ({}));
      const mod = MODELOS_PERMITIDOS.has(modelo) ? modelo : 'gemini-2.5-flash';
      if (!payload || typeof payload !== 'object') return json({ erro: 'Payload inválido.' }, 400, request);
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${mod}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body: JSON.stringify(payload),
      });
      const txt = await r.text();
      return new Response(txt, {
        status: r.status,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(request) },
      });
    }

    return json({ erro: 'Rota não encontrada.' }, 404, request);
  },
};
