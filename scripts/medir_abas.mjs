// scripts/medir_abas.mjs — mede a troca de abas (só desenvolvimento): Chrome headless, CPU 4× mais lenta (celular),
// dados de teste (tests/semente.js) e login simulado SÓ neste teste. Para cada aba mede:
//   pinta = hash mudou → #tela mostra conteúdo real (não esqueleto/antiga) · completo = última mudança na #tela
//   tarefas longas (>50 ms) durante a troca. Uso: node scripts/medir_abas.mjs [--dias 180] [--voltas 2]
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (n, p) => { const i = process.argv.indexOf(n); return i > 0 ? Number(process.argv[i + 1]) : p; };
const DIAS = arg('--dias', 180), VOLTAS = arg('--voltas', 2), TREINOS = arg('--treinos', 250);
const RAIZ = normalize(join(dirname(fileURLToPath(import.meta.url)), '..'));
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const servidor = createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  try { res.writeHead(200, { 'content-type': TIPOS[extname(p)] || 'application/octet-stream' }); res.end(await readFile(normalize(join(RAIZ, p)))); } catch { res.writeHead(404); res.end(); }
});
await new Promise((ok) => servidor.listen(0, ok));
const URL_APP = `http://localhost:${servidor.address().port}/`;

let nav;
for (const channel of ['chrome', 'msedge']) { try { nav = await chromium.launch({ channel }); break; } catch {} }
const ctx = await nav.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
// login simulado só no teste: sessão "autorizada" local e Worker desligado (sem rede)
await ctx.addInitScript(async () => {
  try {
    localStorage.setItem('dietaWorkerUrl', 'off');
    if (!localStorage.getItem('dietaAuth')) {
      const { HASHES_AUTORIZADOS } = await import('/js/auth.js');
      localStorage.setItem('dietaAuth', JSON.stringify({ autorizado: true, hash: HASHES_AUTORIZADOS[0] }));
    }
  } catch {}
});
const p = await ctx.newPage();
const erros = [];
p.on('pageerror', (e) => erros.push(e.message));
await p.goto(URL_APP); await p.waitForSelector('#tela');
await p.evaluate(async ([dias, treinos]) => {
  const m = await import('./tests/semente.js'); await m.semear({ dias });
  // treinos sintéticos (volume parecido com o real): N sessões × 6 exercícios × 4 séries
  const { db } = await import('./js/db.js'); const { EXERCICIOS } = await import('./js/exercicios.js');
  const hoje = Date.now();
  for (let i = 0; i < treinos; i++) {
    const ini = hoje - (i + 1) * 86400000 * 1.4;
    const d = new Date(ini); const data = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const exercicios = Array.from({ length: 6 }, (_, j) => { const e = EXERCICIOS[(i * 7 + j * 13) % EXERCICIOS.length];
      return { id: e.id, nome: e.nome, series: Array.from({ length: 4 }, (_, k) => ({ tipo: k ? 'trabalho' : 'aquec', kg: 20 + (i % 30), reps: 8 + (k % 4), feita: true, feitaEm: ini + k * 90000 })) }; });
    await db.put('workouts', `w${i}`, { id: `w${i}`, nome: i % 2 ? 'Peito e Tríceps' : 'Costas e Bíceps', data, inicioMs: ini, fimMs: ini + 3600000, exercicios });
  }
}, [DIAS, TREINOS]);
await p.reload(); await p.waitForSelector('.nav a[data-rota="treino"]');
await p.waitForTimeout(2500);

await p.evaluate(async () => { const { db } = await import('./js/db.js'); for (const f of ['get', 'getAll', 'put']) { const o = db[f].bind(db); db[f] = async (...a) => { const t = performance.now(); try { return await o(...a); } finally { const dt = performance.now() - t; window.__dbMs = (window.__dbMs || 0) + dt; window.__dbN = (window.__dbN || 0) + 1; (window.__dbL ||= []).push(f + ':' + a[0] + (a[1] !== undefined ? '/' + a[1] : '') + '=' + Math.round(dt)); } }; } });
const cdp = await ctx.newCDPSession(p);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

async function trocar(rota) {
  const r = p.evaluate((rota) => new Promise((ok) => {
    const tela = document.getElementById('tela');
    const antes = tela.firstElementChild;
    const t0 = performance.now();
    let pinta = null, ultima = t0;
    const longas = [];
    const po = new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.startTime >= t0) longas.push(Math.round(e.duration)); });
    try { po.observe({ type: 'longtask' }); } catch {}
    const real = () => {
      const f = tela.firstElementChild;
      return f && f !== antes && !f.classList.contains('esqueleto') && tela.dataset.rotaAtual === rota;
    };
    const mo = new MutationObserver(() => {
      ultima = performance.now();
      if (pinta === null && real()) pinta = ultima - t0;
    });
    mo.observe(tela, { childList: true, subtree: true, attributes: true, characterData: true });
    let quieto;
    const conferir = () => {
      clearTimeout(quieto);
      quieto = setTimeout(() => {
        if (performance.now() - ultima < 700 && performance.now() - t0 < 8000) return conferir();
        mo.disconnect(); po.disconnect();
        ok({ rota, clique: Math.max(0, ...(window.__ev || [0])), pinta: Math.round(pinta ?? (ultima - t0)), completo: Math.round(ultima - t0), longas, db: Math.round(window.__dbMs), dbN: window.__dbN, dbL: window.__dbL.join(' ') });
      }, 700);
    };
    // pintura real: espera o próximo frame depois da mutação
    window.__dbMs = 0; window.__dbN = 0; window.__dbL = [];
    window.__ev = [];
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'click' || e.name === 'pointerup') window.__ev.push(Math.round(e.duration)); }).observe({ type: 'event', durationThreshold: 16, buffered: false }); } catch {}
    window.__fim = () => conferir();
    setTimeout(() => window.__fim(), 0);
  }), rota);
  await p.waitForTimeout(30);
  await p.click(`.nav a[data-rota="${rota}"]`);
  return r;
}

const ABAS = ['nutri', 'treino', 'corpo', 'config', 'adicionar', 'diario'];
const res = [];
const PERFIL = (() => { const i = process.argv.indexOf('--perfil'); return i > 0 ? process.argv[i + 1] : ''; })();
const perfis = {};
for (let v = 1; v <= VOLTAS; v++) for (const a of ABAS) {
  const perf = PERFIL && v === VOLTAS && (PERFIL === 'todas' || PERFIL.split(',').includes(a));
  if (perf) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start'); }
  if (process.argv.includes('--sync')) {
    // simula a sincronização gravando enquanto se usa o app (30 dias do diário + 10 treinos regravados)
    await p.evaluate(async () => { const { db } = await import('./js/db.js');
      const ds = (await db.getAll('diary')).slice(-30), ws = (await db.getAll('workouts')).slice(0, 10);
      for (const [k, v] of ds) db.put('diary', k, v); for (const [k, v] of ws) db.put('workouts', k, v); });
  }
  res.push({ volta: v, ...(await trocar(a)) });
  if (perf) {
    const { profile } = await cdp.send('Profiler.stop');
    const self = new Map(), dt = profile.timeDeltas, ids = profile.samples;
    const porId = new Map(profile.nodes.map((n) => [n.id, n]));
    for (let i = 0; i < ids.length; i++) {
      const n = porId.get(ids[i]); const cf = n.callFrame;
      if (['(idle)', '(program)', '(garbage collector)'].includes(cf.functionName)) continue;
      const k = `${cf.functionName || '(anônima)'} ${cf.url.split('/').slice(-2).join('/')}:${cf.lineNumber + 1}`;
      self.set(k, (self.get(k) || 0) + (dt[i] || 0) / 1000);
    }
    perfis[a] = [...self].sort((x, y) => y[1] - x[1]).slice(0, 12).map(([k, ms]) => `${ms.toFixed(0).padStart(5)} ms  ${k}`);
  }
}
await nav.close(); servidor.close();

console.log(`Troca de abas — CPU 4× mais lenta, ${DIAS} dias de diário, ${TREINOS} treinos`);
console.log('volta  aba     clique+desenho(ms)  pinta(ms)  completo(ms)  banco(ms/leituras)  tarefas longas');
for (const r of res) console.log(`${String(r.volta).padEnd(6)} ${r.rota.padEnd(10)} ${String(r.clique).padStart(14)} ${String(r.pinta).padStart(9)} ${String(r.completo).padStart(13)}  ${String(r.db + '/' + r.dbN).padStart(18)}  ${r.longas.join(', ')}`);
const med = (k, v) => { const xs = res.filter((r) => r.volta === v).map((r) => r[k]).sort((a, b) => a - b); return xs[Math.floor(xs.length / 2)]; };
for (let v = 1; v <= VOLTAS; v++) console.log(`mediana volta ${v}: pinta ${med('pinta', v)} ms · completo ${med('completo', v)} ms`);
if (process.argv.includes('--detalhe')) for (const r of res) console.log(r.volta, r.rota, r.dbL);
for (const [a, l] of Object.entries(perfis)) console.log(`\n== perfil ${a} (tempo próprio, CPU 4×)\n` + l.join('\n'));
if (erros.length) console.log('erros na página:', erros.slice(0, 5).join(' | '));
