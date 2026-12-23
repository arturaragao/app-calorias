// tests/ponte.test.mjs — ponte de IA com um claude falso, porta, pasta temporária e token próprios.
// Roda sozinho (node tests/ponte.test.mjs) e não usa cota nenhuma.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PONTE = fileURLToPath(new URL('../scripts/ponte-ia.mjs', import.meta.url));
const base = mkdtempSync(join(tmpdir(), 'teste-ponte-'));
const tmpPonte = join(base, 'tmp'); mkdirSync(tmpPonte);
const registro = join(base, 'chamada.json');
const falso = join(base, 'claude-falso.mjs');
writeFileSync(falso, `
import { writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
if (process.argv.includes('--version')) { console.log('0.0.0'); process.exit(0); }
let entrada = '';
process.stdin.on('data', (d) => (entrada += d));
process.stdin.on('end', () => {
  const reg = { args: process.argv.slice(2), entrada, cwd: process.cwd(), token: process.env.PONTE_TOKEN || null, pid: process.pid };
  const salvar = () => writeFileSync(${JSON.stringify(registro)}, JSON.stringify(reg));
  if (entrada.includes('MODO-TRAVAR')) {
    reg.neto = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore' }).pid;
    salvar(); setInterval(() => {}, 1000); return;
  }
  salvar();
  if (entrada.includes('MODO-ERRO')) { console.error('SEGREDO-STDERR exame'); process.exit(3); }
  const r = entrada.includes('MODO-LIXO') ? 'SEGREDO-RESPOSTA {quebrado' : '{"itens":[]}';
  console.log(JSON.stringify({ type: 'system' }));
  console.log(JSON.stringify({ type: 'result', result: r }));
});
`);

// sobras para a limpeza de início: só a primeira é da ponte
const sobra = join(tmpPonte, 'ponte-ia-AbC123');
const alheias = ['ponte-ia-nao-e-minha', 'outra-AbC123'].map((n) => join(tmpPonte, n));
for (const d of [sobra, ...alheias]) mkdirSync(d);

const porta = await new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const token = randomBytes(24).toString('hex');
let log = '';
const servidor = spawn(process.execPath, [PONTE], {
  env: { ...process.env, PONTE_TOKEN: token, PONTE_PORTA: String(porta), PONTE_HOST: '127.0.0.1', PONTE_MOTOR: 'auto',
    PONTE_CLAUDE: falso, PONTE_TIMEOUT_MS: '8000', TEMP: tmpPonte, TMP: tmpPonte, TMPDIR: tmpPonte },
});
servidor.stdout.on('data', (d) => (log += d));
servidor.stderr.on('data', (d) => (log += d));

let ok = 0;
const falhas = [];
const t = async (nome, fn) => { try { await fn(); ok++; } catch (e) { falhas.push(`${nome}: ${e.message}`); } };
const eq = (a, b, m = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const espera = async (cond, ms = 6000) => { const fim = Date.now() + ms; while (!cond()) { if (Date.now() > fim) throw new Error('tempo esgotado'); await new Promise((r) => setTimeout(r, 50)); } };
const ler = () => JSON.parse(readFileSync(registro, 'utf8'));
const url = `http://127.0.0.1:${porta}`;
const cab = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
const ia = async (corpo, extra = {}) => {
  const r = await fetch(`${url}/ia`, { method: 'POST', headers: cab, body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo), ...extra });
  return { status: r.status, j: await r.json() };
};
const texto = (s, o = {}) => ({ partes: [{ tipo: 'texto', text: s }], motor: 'claude', ...o });

try {
  await espera(() => log.includes('ativa em'));

  await t('limpeza: apaga só ponte-ia-XXXXXX', () => eq([existsSync(sobra), ...alheias.map(existsSync)], [false, true, true]));

  await t('health: claude ativo e agy pausado com mensagem', async () => {
    const j = await (await fetch(`${url}/health`, { headers: cab })).json();
    eq(j.motores, ['claude']);
    if (!/pausado por segurança/.test(j.pausados?.agy)) throw new Error('sem aviso de pausa');
  });

  await t('token errado: 401', async () => eq((await fetch(`${url}/health`, { headers: { Authorization: 'Bearer x' } })).status, 401));

  await t('agy recusado sem chamar motor nenhum', async () => {
    const r = await ia(texto('oi', { motor: 'agy' }));
    eq([r.status, r.j.codigo, existsSync(registro)], [403, 'agy_pausado', false]);
  });

  await t('claude: sem ferramentas, sem sessão, foto pela entrada, sem token no ambiente', async () => {
    const r = await ia({ ...texto('arroz', { motor: 'auto', modelo: 'analitico' }), partes: [{ tipo: 'texto', text: 'arroz' }, { tipo: 'imagem', mime: 'image/png', data: 'QUJD' }] });
    eq([r.status, r.j.motor, r.j.dados], [200, 'claude', { itens: [] }]);
    const c = ler();
    for (const a of ['--safe-mode', '--strict-mcp-config', '--no-session-persistence', '--disable-slash-commands', '--no-chrome']) if (!c.args.includes(a)) throw new Error(`faltou ${a}`);
    const val = (n) => c.args[c.args.indexOf(n) + 1];
    eq([val('--tools'), val('--permission-mode'), val('--model')], ['', 'dontAsk', 'sonnet']);
    if (c.args.some((a) => /allowedTools|add-dir|dangerously/i.test(a))) throw new Error('opção que libera acesso');
    eq(JSON.parse(c.entrada).message.content[1], { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'QUJD' } });
    eq(c.token, null, 'token');
    eq(existsSync(c.cwd), false, 'pasta temporária apagada');
  });

  for (const modo of ['MODO-ERRO', 'MODO-LIXO']) {
    await t(`erro genérico (${modo})`, async () => {
      const r = await ia(texto(modo));
      eq(r.status, 502);
      if (/SEGREDO|claude|--|[A-Z]:\\/i.test(r.j.erro)) throw new Error(`vazou: ${r.j.erro}`);
      if (/SEGREDO|MODO-/.test(log)) throw new Error('log da ponte guardou conteúdo');
    });
  }

  await t('corpo inválido: 400 sem eco', async () => {
    const r = await ia('SEGREDO{');
    eq([r.status, r.j.erro], [400, 'Requisição inválida.']);
  });

  await t('uma por vez (429) e cancelamento mata a árvore e libera a ponte', async () => {
    rmSync(registro, { force: true });
    const ctrl = new AbortController();
    const primeira = ia(texto('MODO-TRAVAR'), { signal: ctrl.signal }).catch((e) => e.name);
    await espera(() => existsSync(registro));
    const { pid, neto } = ler();
    eq((await ia(texto('outra'))).status, 429);
    ctrl.abort();
    eq(await primeira, 'AbortError');
    await espera(() => !vivo(pid) && !vivo(neto));
    let status = 429;
    for (let i = 0; i < 40 && status === 429; i++) { status = (await ia(texto('depois'))).status; await new Promise((r) => setTimeout(r, 50)); }
    eq(status, 200);
  });

  await t('tempo esgotado mata a árvore e responde 502', async () => {
    rmSync(registro, { force: true });
    const r = await ia(texto('MODO-TRAVAR'));
    eq(r.status, 502);
    const { pid, neto } = ler();
    await espera(() => !vivo(pid) && !vivo(neto));
  });

  await t('nenhuma pasta temporária sobrando', async () => {
    await espera(() => readdirSync(tmpPonte).filter((n) => /^ponte-ia-[A-Za-z0-9]{6}$/.test(n)).length === 0);
  });
} catch (e) {
  falhas.push(`preparação: ${e.message}`);
} finally {
  servidor.kill();
  rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

console.log(`ponte: ${ok} aprovados, ${falhas.length} reprovados`);
falhas.forEach((f) => console.log(`  x ${f}`));
process.exit(falhas.length ? 1 : 0);
