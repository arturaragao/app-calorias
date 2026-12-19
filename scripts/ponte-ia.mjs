// scripts/ponte-ia.mjs — micro-servidor local (zero dependências) para usar Antigravity (`agy -p`) ou
// Claude Code (`claude -p`) com as cotas dos seus planos pessoais, de forma privada (via Tailscale Serve em HTTPS).
// Uso:
//   PONTE_TOKEN="seu-token-forte-16-chars+" PONTE_ORIGEM="https://seu-usuario.github.io" node scripts/ponte-ia.mjs
// Variáveis opcionais:
//   PONTE_PORTA=8787  PONTE_HOST=127.0.0.1  PONTE_MOTOR=auto|agy|claude

import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { timingSafeEqual } from 'node:crypto';
import { writeFile, rm, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORTA = Number(process.env.PONTE_PORTA || 8787);
const HOST = process.env.PONTE_HOST || '127.0.0.1';
const TOKEN = String(process.env.PONTE_TOKEN || '').trim();
const MOTOR = String(process.env.PONTE_MOTOR || 'auto').toLowerCase();
const MODELO_AGY = String(process.env.PONTE_MODELO || 'helium').trim();
const ORIGEM = String(process.env.PONTE_ORIGEM || 'https://seu-usuario.github.io').replace(/\/+$/, '');
const MAX_BYTES = 12 * 1024 * 1024;
const MAX_PARTES = 8;
const MAX_IMAGENS = 4;

if (!TOKEN || TOKEN.length < 16) {
  console.error('Erro: defina PONTE_TOKEN com pelo menos 16 caracteres.');
  process.exit(1);
}

const TOKEN_BUF = Buffer.from(`Bearer ${TOKEN}`, 'utf8');
const dirsAtivos = new Set();

const limparTodos = async () => {
  for (const d of [...dirsAtivos]) {
    dirsAtivos.delete(d);
    await rm(d, { recursive: true, force: true }).catch(() => {});
  }
};
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => { await limparTodos(); process.exit(0); });
}

const REGEX_LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const cabCors = (req) => {
  const o = String(req.headers.origin || '');
  const permitida = o === ORIGEM || REGEX_LOCAL.test(o) ? o : ORIGEM;
  return {
    'Access-Control-Allow-Origin': permitida,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Vary': 'Origin',
    'Content-Type': 'application/json; charset=utf-8',
  };
};

const responder = (req, res, status, obj) => {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, cabCors(req));
  res.end(JSON.stringify(obj));
};

const lerCorpo = (req) => new Promise((ok, erro) => {
  const chunks = [];
  let total = 0;
  req.on('data', (c) => {
    total += c.length;
    if (total > MAX_BYTES) {
      const e = new Error('Corpo grande demais (limite 12 MB).');
      e.status = 413;
      erro(e);
      req.destroy();
      return;
    }
    chunks.push(c);
  });
  req.on('end', () => ok(Buffer.concat(chunks).toString('utf8')));
  req.on('error', erro);
});

const autenticado = (req) => {
  const recebido = Buffer.from(String(req.headers.authorization || ''), 'utf8');
  if (recebido.length !== TOKEN_BUF.length) return false;
  return timingSafeEqual(recebido, TOKEN_BUF);
};

const rodarCli = (cmd, args, cwd, inputStdin = null) => new Promise((ok, erro) => {
  const child = execFile(cmd, args, { cwd, timeout: 120000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
    if (err) return erro(new Error(stderr || err.message));
    ok(String(stdout || ''));
  });
  if (inputStdin != null && child.stdin) {
    child.stdin.write(inputStdin);
    child.stdin.end();
  }
});

const extrairJson = (txt) => {
  const s = String(txt || '').trim();
  try { return JSON.parse(s); } catch {}
  const i = s.indexOf('{'), j = s.lastIndexOf('}');
  if (i >= 0 && j > i) return JSON.parse(s.slice(i, j + 1));
  throw new Error('CLI não devolveu um JSON válido.');
};

const detectarMotores = async () => {
  const ativos = [];
  for (const cmd of ['agy', 'claude']) {
    try { await rodarCli(cmd, ['--version'], process.cwd()); ativos.push(cmd); } catch {}
  }
  return ativos;
};

const argsSeguros = (motor) => {
  // Evita execução de shell/edição de arquivos a partir de texto/imagem externa (prompt injection).
  if (motor === 'claude') {
    return ['-p', '--allowedTools', 'Read', '--disallowedTools', 'Bash,Write,Edit,MultiEdit,WebFetch,WebSearch'];
  }
  return MODELO_AGY ? ['-p', '--model', MODELO_AGY] : ['-p'];
};

const servidor = createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') { res.writeHead(204, cabCors(req)); return res.end(); }
    if (!autenticado(req)) return responder(req, res, 401, { ok: false, erro: 'Token inválido.' });

    const url = new URL(req.url || '/', `http://${HOST}:${PORTA}`);
    if (req.method === 'GET' && url.pathname === '/health') {
      const motores = await detectarMotores();
      return responder(req, res, 200, { ok: true, motores, modo: MOTOR, modelo: MODELO_AGY });
    }

    if (req.method === 'POST' && url.pathname === '/ia') {
      let dirTmp = null;
      try {
        const payload = JSON.parse(await lerCorpo(req));
        const partes = (Array.isArray(payload?.partes) ? payload.partes : []).slice(0, MAX_PARTES);
        const esquema = payload?.esquema || null;
        dirTmp = await mkdtemp(join(tmpdir(), 'ponte-ia-'));
        dirsAtivos.add(dirTmp);

        const textos = [];
        const arqs = [];
        for (let i = 0; i < partes.length; i++) {
          const p = partes[i];
          if (p?.tipo === 'texto' && p.text) textos.push(String(p.text));
          else if (p?.tipo === 'imagem' && p.data && arqs.length < MAX_IMAGENS) {
            const ext = /png/i.test(p.mime) ? 'png' : /webp/i.test(p.mime) ? 'webp' : 'jpg';
            const caminho = join(dirTmp, `img-${arqs.length}.${ext}`);
            await writeFile(caminho, Buffer.from(String(p.data), 'base64'), { mode: 0o600 });
            arqs.push(caminho);
          }
        }
        const prompt = [
          'Responda APENAS com um objeto JSON válido (sem markdown, sem comentários). Não execute comandos nem acesse arquivos fora da pasta temporária indicada.',
          esquema ? `Esquema JSON esperado:\n${JSON.stringify(esquema)}` : '',
          arqs.length ? `Arquivos de imagem anexos para inspecionar:\n${arqs.map((a) => `- ${a}`).join('\n')}` : '',
          textos.join('\n\n'),
        ].filter(Boolean).join('\n\n');

        const ordem = MOTOR === 'agy' ? ['agy'] : MOTOR === 'claude' ? ['claude'] : ['agy', 'claude'];
        let ultimoErro = null;
        for (const m of ordem) {
          try {
            const out = await rodarCli(m, argsSeguros(m), dirTmp, prompt);
            const dados = extrairJson(out);
            return responder(req, res, 200, { ok: true, motor: m, dados });
          } catch (e) {
            ultimoErro = e;
          }
        }
        return responder(req, res, 502, { ok: false, erro: ultimoErro?.message || 'Nenhum motor CLI respondeu.' });
      } catch (e) {
        return responder(req, res, e?.status || 400, { ok: false, erro: e?.message || 'Erro ao processar requisição.' });
      } finally {
        if (dirTmp) {
          dirsAtivos.delete(dirTmp);
          await rm(dirTmp, { recursive: true, force: true }).catch(() => {});
        }
      }
    }

    return responder(req, res, 404, { ok: false, erro: 'Rota não encontrada.' });
  } catch (e) {
    return responder(req, res, 500, { ok: false, erro: e?.message || 'Erro interno.' });
  }
});

servidor.listen(PORTA, HOST, () => {
  console.log(`Ponte Privada de IA ativa em http://${HOST}:${PORTA} (motor: ${MOTOR}, origem: ${ORIGEM})`);
});
