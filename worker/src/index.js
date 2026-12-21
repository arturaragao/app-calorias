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
export const MAX_CORPO_GEMINI_BYTES = 8 * 1024 * 1024;
export const CHAVES_GEMINI_PERMITIDAS = new Set(['contents', 'generationConfig', 'systemInstruction', 'tools']);
export const TOOLS_GEMINI_PERMITIDAS = new Set(['url_context', 'google_search']);
const COTA_PADRAO_DIA = 400;
const COTA_TTL_SEG = 2 * 86400;
const LIMITE_ENVIO = 6 * 1024 * 1024; // /sync/enviar
const STATUS_RETRY_CHAVE = new Set([401, 403, 429, 500, 502, 503, 504]);

export function chavesGeminiEnv(env) {
  const bruto = [
    ...String(env?.GEMINI_API_KEYS || '').split(/[,;\r\n]+/),
    String(env?.GEMINI_API_KEY || ''),
  ];
  const vistas = new Set();
  const out = [];
  for (const raw of bruto) {
    const k = raw.trim();
    if (!k || vistas.has(k)) continue;
    vistas.add(k);
    out.push(k);
  }
  return out;
}
export { ContaSync } from './conta-sync.js';
const enc = new TextEncoder();

export function origemPermitida(origin) {
  if (!origin) return '';
  if (ORIGENS_PERMITIDAS.includes(origin)) return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return '';
}

export function validarPayloadGemini(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, erro: 'Payload inválido.' };
  }
  const chaves = Object.keys(payload);
  if (!chaves.length) return { ok: false, erro: 'Payload vazio.' };
  for (const k of chaves) {
    if (!CHAVES_GEMINI_PERMITIDAS.has(k)) {
      return { ok: false, erro: `Chave não permitida no payload: ${k}.` };
    }
  }
  if (!Array.isArray(payload.contents) || !payload.contents.length) {
    return { ok: false, erro: 'Campo contents obrigatório.' };
  }
  if (payload.tools !== undefined) {
    const ok = Array.isArray(payload.tools) && payload.tools.length <= 2
      && payload.tools.every((t) => t && typeof t === 'object' && Object.keys(t).length === 1 && TOOLS_GEMINI_PERMITIDAS.has(Object.keys(t)[0]));
    if (!ok) return { ok: false, erro: 'Ferramenta não permitida no payload.' };
  }
  return { ok: true };
}

export function chaveCotaDiaria(email, agora = new Date()) {
  const dt = agora instanceof Date ? agora : new Date(agora);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `cota:${String(email || '').trim().toLowerCase()}:${y}-${m}-${d}`;
}

export async function consumirCotaDiaria(kv, email, limite = COTA_PADRAO_DIA, agora = new Date()) {
  const lim = Math.max(1, Number(limite) || COTA_PADRAO_DIA);
  if (!kv) return { ok: true, usado: 0, limite: lim };
  const chave = chaveCotaDiaria(email, agora);
  const atual = Number(await kv.get(chave)) || 0;
  if (atual >= lim) return { ok: false, usado: atual, limite: lim };
  const proximo = atual + 1;
  await kv.put(chave, String(proximo), { expirationTtl: COTA_TTL_SEG });
  return { ok: true, usado: proximo, limite: lim };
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

async function exigirSessao(request, env, tokenQuery = '') {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : tokenQuery;
  const s = await verificarSessao(token, env.SESSION_SECRET);
  if (!s) return null;
  if (!listaPermitidos(env).includes(s.email)) return null;
  return s;
}

// IDs OAuth aceitos: o do Worker (segredo) e o ID público do app no GitHub Pages (o mesmo do Rádio/Pato, não é segredo).
// v48.1: só o do Worker era aceito e o login do app (feito com o ID público) virava "Token do Google inválido".
export const CLIENT_ID_APP = '52135680165-osm3mvv6adf2id28e67u5s67rs1kf6js.apps.googleusercontent.com';
export function audiencias(env) {
  return [env.GOOGLE_CLIENT_ID, CLIENT_ID_APP, ...String(env.GOOGLE_CLIENT_IDS || '').split(',')]
    .map((x) => String(x || '').trim()).filter(Boolean);
}
export const audienciaOk = (info, env) => audiencias(env).some((id) => info?.aud === id || info?.azp === id);

async function validarGoogleToken({ idToken, accessToken }, env) {
  let info = null;
  if (idToken) {
    const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
    if (!r.ok) return null;
    info = await r.json();
    if (info.aud && !audienciaOk(info, env)) return null;
  } else if (accessToken) {
    const rt = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`);
    if (!rt.ok) return null;
    const tinfo = await rt.json();
    if (!audienciaOk(tinfo, env)) return null;
    info = tinfo;
    if (!info.email || !info.name) {
      const r = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (r.ok) {
        const ui = await r.json();
        info = { ...tinfo, ...ui };
      }
    }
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
      const nChaves = chavesGeminiEnv(env).length;
      return json({
        ok: true,
        ia: nChaves > 0,
        iaChaves: nChaves,
        drive: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.DIETA_KV),
        sync: !!env.CONTA_SYNC,
      }, 200, request);
    }

    // ---- Sincronização v45 (Durable Object por conta) ----
    if (rota.startsWith('/sync/')) {
      const ehWs = rota === '/sync/ws';
      const ses = await exigirSessao(request, env, ehWs ? (url.searchParams.get('token') || '') : '');
      if (!ses) return json({ erro: 'Sessão inválida.' }, 401, request);
      if (!env.CONTA_SYNC) return json({ erro: 'sync indisponível' }, 503, request);
      const conta = env.CONTA_SYNC.get(env.CONTA_SYNC.idFromName(ses.email));
      const interno = (caminho, init) => conta.fetch(`https://conta${caminho}`, init);
      const repassar = async (r) => new Response(r.body, {
        status: r.status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(request) },
      });

      if (ehWs && request.method === 'GET') {
        if (request.headers.get('Upgrade') !== 'websocket') return json({ erro: 'Esperado WebSocket.' }, 426, request);
        return conta.fetch(new Request(`https://conta/ws?aparelho=${encodeURIComponent(url.searchParams.get('aparelho') || '')}`, request));
      }
      if (rota === '/sync/enviar' && request.method === 'POST') {
        const texto = await request.text();
        if (enc.encode(texto).length > LIMITE_ENVIO) return json({ erro: 'Envio grande demais (máx. 6 MB).' }, 413, request);
        return repassar(await interno('/enviar', { method: 'POST', body: texto }));
      }
      if (rota === '/sync/puxar' && request.method === 'GET') {
        const desde = Math.max(Number(url.searchParams.get('desde')) || 0, 0);
        const limite = Math.min(Math.max(parseInt(url.searchParams.get('limite'), 10) || 500, 1), 1000);
        return repassar(await interno(`/puxar?desde=${desde}&limite=${limite}`));
      }
      if (rota === '/sync/historico' && request.method === 'GET') {
        const q = new URLSearchParams({ store: url.searchParams.get('store') || '', chave: url.searchParams.get('chave') || '' });
        return repassar(await interno(`/historico?${q}`));
      }
      if (rota === '/sync/historico/recentes' && request.method === 'GET') {
        const limite = Math.min(Math.max(parseInt(url.searchParams.get('limite'), 10) || 50, 1), 200);
        return repassar(await interno(`/historico/recentes?limite=${limite}`));
      }
      if (rota === '/sync/estado' && request.method === 'GET') return repassar(await interno('/estado'));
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
      const chaves = chavesGeminiEnv(env);
      if (!chaves.length) return json({ erro: 'Chave GEMINI_API_KEY não configurada no servidor.' }, 503, request);
      const cl = Number(request.headers.get('content-length') || 0);
      if (cl > MAX_CORPO_GEMINI_BYTES) return json({ erro: 'Corpo da requisição excede 8 MB.' }, 413, request);
      const bruto = await request.text();
      if (enc.encode(bruto).byteLength > MAX_CORPO_GEMINI_BYTES) return json({ erro: 'Corpo da requisição excede 8 MB.' }, 413, request);
      let reqBody;
      try { reqBody = JSON.parse(bruto); } catch { return json({ erro: 'JSON inválido.' }, 400, request); }
      const { modelo = 'gemini-2.5-flash', payload } = reqBody || {};
      const mod = MODELOS_PERMITIDOS.has(modelo) ? modelo : 'gemini-2.5-flash';
      const val = validarPayloadGemini(payload);
      if (!val.ok) return json({ erro: val.erro }, 400, request);
      const cota = await consumirCotaDiaria(env.DIETA_KV, ses.email, env.IA_COTA_DIARIA || COTA_PADRAO_DIA);
      if (!cota.ok) return json({ erro: `Cota diária da IA atingida (${cota.limite}/dia).` }, 429, request);
      const inicio = Math.floor(Date.now() / 60000) % chaves.length;
      const corpoGemini = JSON.stringify(payload);
      let ultStatus = 502;
      let ultTxt = JSON.stringify({ erro: 'Falha ao consultar Gemini.' });
      for (let i = 0; i < chaves.length; i++) {
        const chave = chaves[(inicio + i) % chaves.length];
        const ctl = new AbortController();
        const tm = setTimeout(() => ctl.abort(), 16000);
        let r, txt;
        try {
          r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${mod}:generateContent`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chave },
            body: corpoGemini,
            signal: ctl.signal,
          });
          txt = await r.text();
        } catch (e) {
          ultStatus = e?.name === 'AbortError' ? 504 : 502;
          ultTxt = JSON.stringify({ error: { message: e?.name === 'AbortError' ? 'Tempo limite atingido na chave Gemini.' : 'Falha de rede ao consultar Gemini.' } });
          continue;
        } finally {
          clearTimeout(tm);
        }
        if (r.ok || !STATUS_RETRY_CHAVE.has(r.status) || i === chaves.length - 1) {
          return new Response(txt, {
            status: r.status,
            headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(request) },
          });
        }
        ultStatus = r.status;
        ultTxt = txt;
      }
      return new Response(ultTxt, {
        status: ultStatus,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(request) },
      });
    }

    return json({ erro: 'Rota não encontrada.' }, 404, request);
  },
};
