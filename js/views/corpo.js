// views/corpo.js — hub unificado Corpo com sub-abas underline (Evolução · Registros · Fotos & IA).

import { estado } from '../state.js';
import { topo, esc, $, $$ } from '../ui.js';

const ABAS = [
  ['evolucao', 'Evolução'],
  ['registros', 'Registros'],
  ['fotos', 'Fotos & IA'],
];

const HANDLERS = ['onclick', 'oninput', 'onchange', 'onkeydown', 'onsubmit',
  'onpointerdown', 'onpointermove', 'onpointerup', 'onpointercancel', 'oncontextmenu'];

function limpar(el) {
  for (const h of HANDLERS) el[h] = null;
}

export async function render(tela) {
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  const abaQ = qs.get('aba');
  if (abaQ && ABAS.some(([id]) => id === abaQ)) estado.abaCorpo = abaQ;
  if (!estado.abaCorpo || !ABAS.some(([id]) => id === estado.abaCorpo)) estado.abaCorpo = 'evolucao';

  topo('<h1 class="esq">Corpo</h1>');
  tela.innerHTML = `<div class="subtabs" role="tablist" aria-label="Seções de Corpo">
      ${ABAS.map(([id, rot]) => `<button type="button" role="tab" data-corpo-aba="${id}" aria-selected="${id === estado.abaCorpo}">${rot}</button>`).join('')}
    </div>
    <div id="corpo-conteudo"></div>`;

  let req = 0;
  const abrir = async () => {
    const minha = ++req;
    const id = estado.abaCorpo;
    $$('[data-corpo-aba]', tela).forEach((b) => b.setAttribute('aria-selected', b.dataset.corpoAba === id));
    const box = $('#corpo-conteudo', tela);
    limpar(box);
    const palco = document.createElement('div');
    try {
      if (id === 'evolucao') {
        const m = await import('./progresso.js');
        if (minha !== req) return;
        await m.render(palco, { semTopo: true });
      } else if (id === 'registros') {
        const m = await import('./registros.js');
        if (minha !== req) return;
        await m.render(palco, { semTopo: true });
      } else {
        const m = await import('./reg-fotos.js');
        if (minha !== req) return;
        await m.render(palco);
      }
      if (minha !== req) return;
      box.replaceChildren(palco);
    } catch (e) {
      if (minha !== req) return;
      console.error(e);
      box.innerHTML = `<div class="card"><p>Erro ao abrir esta seção.</p><p class="mudo">${esc(String(e.message || e))}</p></div>`;
    }
  };

  tela.querySelector('[role=tablist]').onclick = (e) => {
    const b = e.target.closest('[data-corpo-aba]');
    if (!b || b.dataset.corpoAba === estado.abaCorpo) return;
    estado.abaCorpo = b.dataset.corpoAba;
    abrir();
  };

  await abrir();
}
