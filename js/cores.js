// cores.js — cores editáveis (cor principal vibrante e uma cor fixa por macronutriente).
// Mantém o tema Hevy OLED (#000000 / #121214 no escuro e #f4f5f7 / #ffffff no claro).
// Só o que o usuário mudou é sobrescrito; o resto segue o css/app.css.

export const CORES_PADRAO = { acento: '#0066dc', prot: '#16a34a', carb: '#d97706', gord: '#ea580c', agua: '#0284c7' };
export const NOMES_CORES = { acento: 'Cor principal', prot: 'Proteína', carb: 'Carboidrato', gord: 'Gordura', agua: 'Água' };
export const PALETAS = [
  ['Azul', '#0066dc'], ['Esmeralda', '#10b981'], ['Índigo', '#6366f1'],
  ['Âmbar', '#b45309'], ['Carmesim', '#e11d48'], ['Grafite', '#64748b'],
];
const PALETA_POR_HEX = {
  '#0066dc': 'azul', '#10b981': 'esmeralda', '#6366f1': 'indigo',
  '#b45309': 'ambar', '#e11d48': 'carmesim', '#64748b': 'grafite',
};

export const paletaKitParaCor = (hex) => PALETA_POR_HEX[String(hex || '').toLowerCase()] || 'azul';

const mix = (c, pct, com) => `color-mix(in srgb, ${c} ${pct}%, ${com})`;
const hexValido = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim() : null);

/** CSS das cores personalizadas (string vazia = tudo padrão). Pura: testável em Node. */
export function cssCores(c = {}) {
  const claro = [], escuro = [];
  const aRaw = hexValido(c.acento);
  const a = aRaw && aRaw.toLowerCase() !== CORES_PADRAO.acento ? aRaw : null;
  if (a) {
    claro.push(`--acento:${a}`, `--acento-forte:${mix(a, 82, '#000')}`, `--acento-suave:${mix(a, 14, '#fff')}`, '--acento-txt:#fff',
      `--bg:#f4f5f7`, `--sup:#ffffff`, `--sup2:#eef0f4`, `--sup3:#f8f9fb`, `--borda:#e2e8f0`);
    escuro.push(`--acento:${mix(a, 88, '#fff')}`, `--acento-forte:${a}`, `--acento-suave:${mix(a, 24, '#000')}`, '--acento-txt:#fff',
      `--bg:#000000`, `--sup:#121214`, `--sup2:#1c1c1f`, `--sup3:#0a0a0c`, `--borda:#26262a`);
  }
  for (const k of ['prot', 'carb', 'gord', 'agua']) {
    const val = hexValido(c[k]);
    if (!val || val.toLowerCase() === CORES_PADRAO[k]) continue;
    claro.push(`--${k}:${val}`);
    escuro.push(`--${k}:${mix(val, 82, '#fff')}`);
  }
  if (!claro.length) return '';
  const e = escuro.join(';');
  return `:root{${claro.join(';')}}` +
    `@media (prefers-color-scheme: dark){:root:not([data-tema="claro"]){${e}}}` +
    `:root[data-tema="escuro"]{${e}}`;
}

/** Aplica no documento e guarda o CSS para o index.html pintar certo já na abertura. */
export function aplicarCores(c) {
  const css = cssCores(c);
  let st = document.getElementById('cores-usuario');
  if (!st) { st = document.createElement('style'); st.id = 'cores-usuario'; document.head.appendChild(st); }
  st.textContent = css;
  try {
    if (css) localStorage.setItem('coresCss', css); else localStorage.removeItem('coresCss');
  } catch {}
}
