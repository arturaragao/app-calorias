// sw.js — cache versionado leve (offline). Ao mudar arquivos, incremente VERSAO.
const VERSAO = 'v58';   // manter igual a js/versao.js
const CACHE = `calorias-${VERSAO}`;
const CACHE_DADOS = 'calorias-dados-v1';
const ARQUIVOS_DADOS = new Set(['foods.json', 'porcoes.json']);
const ehArquivoDados = (u) => {
  const limpo = String(u || '').split('?')[0].replace(/^\.\//, '');
  return ARQUIVOS_DADOS.has(limpo) || limpo.endsWith('/foods.json') || limpo.endsWith('/porcoes.json');
};
const ARQUIVOS = [
  './', 'index.html', 'css/app.css', 'css/treino.css', 'css/nutri.css', 'manifest.webmanifest', 'foods.json', 'porcoes.json',
  'js/app.js', 'js/auth.js', 'js/worker-cli.js', 'js/db.js', 'js/diary.js', 'js/foods.js', 'js/goals.js', 'js/state.js', 'js/ui.js', 'js/rascunhos.js', 'js/utils.js',
  'js/exercicios.js', 'js/exercicios-midia.js', 'exercicios-repcount.json', 'js/treino.js', 'js/treino-pro.js', 'js/treino-hoje.js', 'js/arrastar.js', 'js/mapa-muscular.js', 'js/views/treino.js', 'js/views/corpo.js',
  'icons/corpo-anatomia.png',
  'js/nutri-plus.js', 'js/projetos.js', 'js/views/nutri.js', 'js/views/projeto-ui.js',
  'js/custom.js', 'js/csv.js', 'js/photos.js', 'js/off.js', 'js/views/scanner.js',
  'js/body.js', 'js/chart.js', 'js/views/registros.js', 'js/views/reg-peso.js', 'js/views/reg-agua.js',
  'js/views/reg-medidas.js', 'js/views/reg-dobras.js', 'js/views/importar-medidas.js', 'js/armazenamento.js',
  'js/views/diario.js', 'js/views/recorrentes-ui.js', 'js/views/camera.js', 'js/views/adicionar.js', 'js/views/quantidade.js', 'js/views/metas.js',
  'js/views/onboarding.js', 'js/views/config.js', 'js/views/progresso.js',
  'js/progress.js', 'js/backup.js', 'js/versao.js',
  'js/views/alimento-form.js', 'js/views/receita.js', 'js/views/fotos.js', 'js/views/importar.js',
  'js/ia.js', 'js/ia-motor.js', 'js/coach-memoria.js', 'js/consulta.js', 'js/views/especialista-ui.js', 'js/views/consulta-ui.js', 'js/drive.js', 'js/views/foto-ia.js', 'js/views/drive-ui.js', 'js/sync.js', 'js/sync-rede.js', 'js/views/sync-ui.js', 'js/mesclar.js', 'js/sync-estado.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
  'icons/atalho-adicionar.png', 'icons/atalho-codigo.png', 'icons/atalho-peso.png', 'icons/atalho-foto.png', 'icons/atalho-falar.png', 'icons/atalho-agua.png',
  'js/views/relatorio-img.js', 'js/views/salvas.js',
  'js/micros.js', 'js/exportar.js', 'js/views/micros-ui.js', 'js/views/reg-fotos.js', 'js/views/relatorio-pdf.js',
  'js/layout.js', 'js/layout-ordem.js', 'js/inteligencia.js', 'js/voz.js', 'js/views/sugestao.js', 'js/ia-cota.js', 'js/ia-local.js', 'js/coach.js', 'js/vazio.js', 'js/views/tour.js', 'js/cores.js', 'js/views/detalhe-dia.js',
  'js/icones.js', 'icons/sprite.svg', 'js/views/acoes.js', 'js/frase.js',
  'js/views/frase-ui.js', 'js/views/cesta.js', 'js/views/copiar-dias.js', 'js/views/compartilhado.js',
  'js/checkin.js', 'js/nutricao.js', 'js/padroes.js', 'js/perguntas.js', 'js/views/checkin-ui.js', 'js/views/dados.js', 'js/views/inteligencia-ui.js',
  'js/planejamento.js', 'js/views/plano.js', 'js/views/restaurante.js', 'js/jejum.js', 'js/views/atalhos-ui.js', 'js/views/boas-vindas.js', 'js/instantaneos.js',
];

// Apenas o núcleo mínimo no install: evita 107 requisições simultâneas e deixa PC/celular instantâneos.
const CORE_SHELL = [
  './', 'index.html', 'css/app.css', 'css/treino.css', 'css/nutri.css',
  'manifest.webmanifest', 'icons/sprite.svg', 'icons/icon-192.png', 'icons/corpo-anatomia.png',
  'js/app.js', 'js/auth.js', 'js/db.js', 'js/state.js', 'js/ui.js', 'js/rascunhos.js',
  'js/utils.js', 'js/versao.js', 'js/cores.js', 'js/icones.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(CORE_SHELL.map((u) => new Request(u, { cache: 'reload' }))))
      // sem skipWaiting aqui: o SW novo espera a página pedir ('pular-espera') para não forçar recarga
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith('calorias-') && k !== CACHE && k !== CACHE_DADOS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function aquecerCache() {
  const c = await caches.open(CACHE);
  const cDados = await caches.open(CACHE_DADOS);
  const faltam = [];
  for (const u of ARQUIVOS) {
    const dest = ehArquivoDados(u) ? cDados : c;
    if (!(await dest.match(new URL(u, self.registration.scope).href))) faltam.push(u);
  }
  for (let i = 0; i < faltam.length; i += 3) {
    await Promise.allSettled(faltam.slice(i, i + 3).map(async (u) => {
      try {
        const r = await fetch(u);
        if (r && r.ok) await (ehArquivoDados(u) ? cDados : c).put(new URL(u, self.registration.scope).href, r);
      } catch {}
    }));
    await new Promise((r) => setTimeout(r, 150));
  }
}

self.addEventListener('message', (e) => {
  if (e.data === 'pular-espera') self.skipWaiting();
  else if (e.data === 'aquecer-cache') e.waitUntil(aquecerCache());
});

async function receberCompartilhado(req) {
  try {
    const f = await req.formData();
    const c = await caches.open('compartilhado');
    for (const k of await c.keys()) await c.delete(k);
    const arqs = f.getAll('imagens').filter((x) => x && typeof x !== 'string' && x.size);
    await Promise.all(arqs.slice(0, 3).map((x, i) => c.put(`./compartilhado/${i}`, new Response(x, { headers: { 'content-type': x.type || 'image/jpeg' } }))));
    const meta = { titulo: f.get('title') || '', texto: f.get('text') || '', url: f.get('url') || '', imagens: Math.min(arqs.length, 3), em: Date.now() };
    await c.put('./compartilhado/meta', new Response(JSON.stringify(meta), { headers: { 'content-type': 'application/json' } }));
  } catch (err) {}
  return Response.redirect('./#compartilhado', 303);
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.origin === location.origin && url.pathname.endsWith('/compartilhar')) {
    e.respondWith(receberCompartilhado(e.request));
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Respostas opacas cross-origin (ex.: repcountapp.com) sofrem padding de ~7 MB cada no Chromium e inflam o armazenamento.
  // Cache-first apenas para arquivos da própria origem; dados (foods.json/porcoes.json) ficam em CACHE_DADOS persistente.
  // Abre o cache DO DIETA pelo nome e procura a chave exata (sem ?v=). Nunca usar caches.match com ignoreSearch:
  // o endereço é dividido com o Rádio e o Pato, cujos caches têm milhares de imagens, e a busca varria todos eles.
  const nomeCache = ehArquivoDados(url.pathname) ? CACHE_DADOS : CACHE;
  const chave = e.request.mode === 'navigate' ? new URL('index.html', self.registration.scope).href : url.origin + url.pathname;
  e.respondWith((async () => {
    const c = await caches.open(nomeCache);
    const r = await c.match(chave);
    if (r) return r;
    try {
      const resp = await fetch(e.request);
      if (resp && resp.ok && resp.type === 'basic') c.put(chave, resp.clone()).catch(() => {});
      return resp;
    } catch {
      return (await (await caches.open(CACHE)).match(new URL('index.html', self.registration.scope).href)) || Response.error();
    }
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const destino = e.notification.data?.url || './#treino';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((lista) => {
      const cliente = lista.find((c) => c.url.includes(self.location.origin));
      if (cliente) {
        cliente.focus?.();
        return cliente.navigate?.(destino).catch(() => {});
      }
      return self.clients.openWindow?.(destino);
    })
  );
});
