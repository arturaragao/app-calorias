// views/nutri.js — Tela unificada Nutrição 2.0 (Kit UI v3):
// Despensa & Geladeira | Chef IA (fechar o dia) | Nutricionista (saúde e micros) | Compras Inteligentes.

import { db } from '../db.js';
import { estado, lerDia, gravarDia, pesoAtual } from '../state.js';
import { ic } from '../icones.js';
import { topo, esc, $, aviso, abrirFolha, fecharFolha, vibrar } from '../ui.js';
import { chaveData, somarDias, fmtKcal, fmtMacro, fmtNum, fmtData, idadeEm, normalizar, uid } from '../utils.js';
import { carregarBase, buscar } from '../foods.js';
import { totalDia, ehTreino, diaTeveTreino, criarItem, criarItemRapido, adicionarItem, distribuicaoRefeicoes, proximaRefeicao, alvoRefeicao } from '../diary.js';
import { metaDoDia } from '../goals.js';
import { comprimir } from '../photos.js';
import { motorIA, escanearDespensaFoto, sugerirChefIA, analiseNutricionistaIA, analisarComprasIA } from '../ia.js';
import { montarDossieIntegrado } from '../coach-memoria.js';
import { refeicaoPeloHorario } from './sugestao.js';
import { renderEspecialista } from './especialista-ui.js';
import {
  CATEGORIAS_DESPENSA, STATUS_DESPENSA, STATUS_ROTULO, proximoStatus, inferirCategoriaDespensa,
  analisarSaudePeriodo, sugerirComprasInteligentes, sugerirRefeicoesDespensa,
  calcularRazoesClinicas, oraculoNutrientes,
} from '../nutri-plus.js';

const ABAS = [
  ['despensa', 'Despensa'],
  ['chef', 'Chef'],
  ['nutri', 'Saúde'],
  ['compras', 'Compras'],
  ['ia', 'Nutri IA'],
];

let telaEl = null;
let abaAtual = 'despensa';
let periodoSaude = 7;
let itensDespensa = [];
let baseAlim = [];
let indiceAlim = [];
let analiseAtual = null;
let iaChefCache = null;
let iaNutriCache = null;
let iaComprasCache = null;
let chefRefSel = null;
let examesCache = [];
let buscaDesp = '';

const idadePerfil = (p) => (p?.nascimento ? idadeEm(p.nascimento) : p?.idade || 30);

async function carregarDespensa() {
  const [rows, ex] = await Promise.all([
    db.getAll('pantry'),
    db.get('kv', 'exames').catch(() => []),
  ]);
  examesCache = Array.isArray(ex) ? ex : [];
  itensDespensa = rows.map(([, v]) => v).filter(Boolean)
    .sort((a, b) => a.categoria.localeCompare(b.categoria, 'pt-BR') || a.nome.localeCompare(b.nome, 'pt-BR'));
}

async function calcularSaude(dias = periodoSaude) {
  const hoje = chaveData();
  const ini = somarDias(hoje, -(dias - 1));
  const [dRows, wRows, peso, ws, ex] = await Promise.all([
    db.getAll('diary'),
    db.getAll('water'),
    pesoAtual(),
    db.getAll('workouts').catch(() => []),
    db.get('kv', 'exames').catch(() => []),
  ]);
  examesCache = Array.isArray(ex) ? ex : [];
  const diarios = dRows.map(([, d]) => d).filter((d) => d?.data >= ini && d?.data <= hoje);
  const metaFn = (dt) => metaDoDia(estado.metas, dt, peso, { treino: diaTeveTreino(diarios.find((x) => x.data === dt), dt, ws) });
  const treinoHoje = diaTeveTreino(diarios.find((x) => x.data === hoje), hoje, ws);
  analiseAtual = analisarSaudePeriodo(diarios, wRows, metaFn, {
    sexo: estado.perfil?.sexo || 'M',
    idade: idadePerfil(estado.perfil),
    peso,
    foods: baseAlim,
    exames: examesCache,
    calorAgua: !!estado.config.agua?.calor,
    treinoHoje,
  });
  return analiseAtual;
}

export async function render(tela) {
  const seqNav = tela?.dataset?.navSeq || '';
  telaEl = tela;
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  const abaQ = q.get('aba');
  if (abaQ && ABAS.some(([id]) => id === abaQ)) abaAtual = abaQ;
  await carregarDespensa();
  if (seqNav && tela.dataset.navSeq !== seqNav) return;
  if (abaAtual === 'despensa') {
    await desenhar();
    Promise.all([
      baseAlim.length ? null : carregarBase().catch(() => ({ foods: [], indice: [] })),
      calcularSaude(periodoSaude).catch(() => null),
    ]).then(([base]) => {
      if (base && Array.isArray(base.foods) && base.foods.length) {
        baseAlim = base.foods;
        indiceAlim = base.indice || [];
      }
      if (telaEl === tela && abaAtual !== 'despensa' && tela.isConnected) desenhar().catch(() => {});
    });
    return;
  }
  const [base] = await Promise.all([
    baseAlim.length ? { foods: baseAlim, indice: indiceAlim } : carregarBase().catch(() => ({ foods: [], indice: [] })),
    calcularSaude(periodoSaude),
  ]);
  baseAlim = Array.isArray(base?.foods) ? base.foods : [];
  indiceAlim = base?.indice || [];
  await desenhar();
}

async function desenhar() {
  topo('<h1 class="esq">Nutrição</h1>');

  if (abaAtual === 'ia') {
    telaEl.innerHTML = `<div class="nt-wrap">
      <div class="subtabs" role="tablist" aria-label="Seções de Nutrição">
        ${ABAS.map(([id, rot]) => `<button type="button" role="tab" data-aba="${id}" aria-selected="${abaAtual === id}">${rot}</button>`).join('')}
      </div>
      <div id="nt-ia-box"></div>
    </div>`;
    telaEl.querySelectorAll('[data-aba]').forEach((b) => {
      b.onclick = () => { abaAtual = b.dataset.aba; desenhar(); };
    });
    await renderEspecialista(telaEl.querySelector('#nt-ia-box'), { papel: 'nutricionista' });
    return;
  }

  let corpo = '';
  if (abaAtual === 'despensa') corpo = renderDespensa();
  else if (abaAtual === 'chef') corpo = await renderChef();
  else if (abaAtual === 'nutri') corpo = renderSaude();
  else corpo = renderCompras();

  telaEl.innerHTML = `<div class="nt-wrap">
    <div class="subtabs" role="tablist" aria-label="Seções de Nutrição">
      ${ABAS.map(([id, rot]) => `<button type="button" role="tab" data-aba="${id}" aria-selected="${abaAtual === id}">${rot}</button>`).join('')}
    </div>
    ${corpo}
  </div>`;

  ligarEventos();
}

// ---------- Sub-aba 1: Despensa & Geladeira ----------

function renderListaDespensa() {
  const q = normalizar(buscaDesp);
  const filtrados = q ? itensDespensa.filter((i) => normalizar(`${i.nome} ${i.categoria}`).includes(q)) : itensDespensa;
  if (!filtrados.length) {
    return `<div class="tr-grupo"><div class="tr-vazio">${q ? 'Nenhum item encontrado para esse filtro.' : 'Sua despensa ainda está vazia. Adicione itens acima ou tire uma foto da geladeira para o Chef IA sugerir refeições.'}</div></div>`;
  }
  const porCat = new Map();
  for (const it of filtrados) (porCat.get(it.categoria) || porCat.set(it.categoria, []).get(it.categoria)).push(it);
  return [...porCat.entries()].map(([cat, lista]) => `
    <div class="tr-sec-h"><h2>${esc(cat)}</h2><span class="mudo">${lista.length}</span></div>
    <div class="tr-grupo">
      ${lista.map((it) => {
        const stSeguro = STATUS_DESPENSA.includes(it.status) ? it.status : 'tem';
        return `<div class="tr-cel sem-ic">
          <div class="tr-cel-txt" data-editar-item="${esc(it.id)}" role="button" tabindex="0">
            <b>${esc(it.nome)}</b>
            <small>${it.validade ? `Validade: ${esc(fmtData(it.validade))}` : 'Toque no selo para mudar status'}</small>
          </div>
          <button type="button" class="nt-status ${stSeguro}" data-status="${esc(it.id)}">${STATUS_ROTULO[stSeguro]}</button>
        </div>`;
      }).join('')}
    </div>`).join('');
}

function renderDespensa() {
  const tem = itensDespensa.filter((i) => i.status === 'tem').length;
  const acab = itensDespensa.filter((i) => i.status !== 'tem').length;

  return `
    <div class="nt-hero">
      <div class="nt-hero-top">
        <b class="num">${tem} ${tem === 1 ? 'item em casa' : 'itens em casa'}</b>
        <span>${acab} acabando ou em falta</span>
      </div>
      <div class="nt-acoes-linha">
        <button type="button" class="tr-btn-largo forte" data-add-item>${ic('plus', 'p')} Adicionar item</button>
        <button type="button" class="tr-btn-largo" data-foto-desp>${ic('camera', 'p')} Foto da geladeira</button>
      </div>
    </div>

    ${itensDespensa.length > 4 ? `<input class="tr-busca" style="margin-bottom:0" type="search" id="nt-busca" placeholder="Filtrar despensa…" value="${esc(buscaDesp)}" aria-label="Filtrar despensa">` : ''}

    <div id="nt-desp-lista">${renderListaDespensa()}</div>
  `;
}

// ---------- Sub-aba 2: Chef (PRÓXIMA refeição calibrada por distribuição + só despensa) ----------

function contextoChef(dia, meta, tot) {
  const refs = estado.config.refeicoes;
  const dist = distribuicaoRefeicoes(refs, estado.config.distRef || {});
  const auto = proximaRefeicao(dia, refs, { dist });
  const ref = (chefRefSel && refs.find((r) => r.id === chefRefSel)) || auto || refs[0];
  const rest = {
    kcal: Math.max(0, Math.round(meta.kcal - tot.kcal)),
    prot: Math.max(0, Math.round(meta.prot - tot.prot)),
    carb: Math.max(0, Math.round(meta.carb - tot.carb)),
    gord: Math.max(0, Math.round(meta.gord - tot.gord)),
  };
  const alvo = alvoRefeicao(meta, refs, dist, ref?.id);
  return { refs, dist, ref, rest, alvo };
}

async function renderChef() {
  const hoje = chaveData();
  const [dia, peso, ws] = await Promise.all([lerDia(hoje), pesoAtual(), db.getAll('workouts').catch(() => [])]);
  const meta = metaDoDia(estado.metas, hoje, peso, { treino: diaTeveTreino(dia, hoje, ws) });
  const tot = totalDia(dia);
  const { refs, ref, rest, alvo } = contextoChef(dia, meta, tot);
  const offline = sugerirRefeicoesDespensa(alvo.cheia.kcal >= 100 ? alvo.cheia : rest, itensDespensa, baseAlim, { n: 3 });
  const lacunas = analiseAtual?.lacunas || [];

  return `
    <div class="nt-hero">
      <div class="nt-hero-top">
        <b class="num">${fmtKcal(alvo.cheia.kcal)} kcal</b>
        <span>alvo de ${esc(ref?.nome || 'refeição')} (${alvo.pct}% do dia)</span>
      </div>
      <label class="campo" style="margin:0"><span>Próxima refeição</span>
        <select id="nt-chef-ref">${refs.map((r) => `<option value="${esc(r.id)}" ${r.id === ref?.id ? 'selected' : ''}>${esc(r.nome)}</option>`).join('')}</select>
      </label>
      <div class="nt-macros">
        <div class="nt-mac"><b>${fmtNum(Math.round(alvo.cheia.prot))} g</b><span>Proteína</span></div>
        <div class="nt-mac"><b>${fmtNum(Math.round(alvo.cheia.carb))} g</b><span>Carbo</span></div>
        <div class="nt-mac"><b>${fmtNum(Math.round(alvo.cheia.gord))} g</b><span>Gordura</span></div>
        <div class="nt-mac"><b>${itensDespensa.filter((i) => i.status === 'tem').length}</b><span>Em casa</span></div>
      </div>
      <small class="mudo" style="margin-top:-4px">Saldo do dia: ${fmtKcal(rest.kcal)} kcal · Ajuste a distribuição em <a href="#config">Configurações</a>.</small>
      <button type="button" class="tr-btn-largo forte" data-chef-ia>${ic('sparkles', 'p')} Receita Chef IA para ${esc(ref?.nome || 'próxima refeição')}</button>
    </div>

    ${lacunas.length ? `<p class="mudo" style="margin:0 4px;font-size:var(--fs-13)">Priorizando lacunas recentes: ${lacunas.map((l) => esc(l.nome)).join(', ')}.</p>` : ''}

    ${iaChefCache?.length ? `
      <div class="tr-sec-h"><h2>Sugestões do Chef IA</h2></div>
      ${iaChefCache.map((s, idx) => renderCardSugestao(s, `ia:${idx}`)).join('')}
    ` : ''}

    <div class="tr-sec-h"><h2>Combinações com a despensa (offline, 0 tokens)</h2></div>
    ${offline.length ? offline.map((s, idx) => renderCardSugestao(s, `off:${idx}`)).join('')
    : `<div class="tr-grupo"><div class="tr-vazio">Cadastre alguns itens marcados como “Tenho” na Despensa (ex.: frango, ovos, arroz, banana, brócolis) para gerar refeições automáticas sem internet.</div></div>`}
  `;
}

function renderCardSugestao(s, chave) {
  const tot = s.totais || {
    kcal: Math.round((s.itens || []).reduce((a, x) => a + (x.kcal || 0), 0)),
    prot: Math.round((s.itens || []).reduce((a, x) => a + (x.prot || 0), 0) * 10) / 10,
    carb: Math.round((s.itens || []).reduce((a, x) => a + (x.carb || 0), 0) * 10) / 10,
    gord: Math.round((s.itens || []).reduce((a, x) => a + (x.gord || 0), 0) * 10) / 10,
  };
  return `<section class="nt-sug">
    <div class="nt-sug-h">
      <div>
        <b>${esc(s.titulo)}</b>
        <div class="nt-sug-meta">${fmtKcal(tot.kcal)} kcal · P ${fmtMacro(tot.prot)} · C ${fmtMacro(tot.carb)} · G ${fmtMacro(tot.gord)}${s.origem === 'ia' ? ` · ${s.soDespensa ? 'só despensa' : 'inclui extra'}` : ''}</div>
      </div>
      <button type="button" class="tr-cel-acao" data-lancar-sug="${chave}">Lançar</button>
    </div>
    <ul class="nt-sug-itens">
      ${(s.itens || []).map((x) => `<li>${esc((x.food?.nome || x.nome || '').split(',')[0])} — <span class="num">${fmtNum(Math.round(x.g || 100))} g</span></li>`).join('')}
    </ul>
    ${s.preparo ? `<p class="nt-sug-preparo">${esc(s.preparo)}</p>` : ''}
    ${s.justificativa ? `<small class="mudo">${esc(s.justificativa)}</small>` : ''}
  </section>`;
}

// ---------- Sub-aba 3: Saúde (análise crítica do período + exames + trocas) ----------

function renderSaude() {
  const a = analiseAtual;
  if (!a || !a.nDias) {
    return `<div class="tr-grupo"><div class="tr-vazio">Registre refeições por alguns dias para liberar a análise de saúde e micronutrientes.</div></div>`;
  }
  const fmtMicro = (v) => fmtNum(v >= 100 ? Math.round(v) : v >= 10 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100);
  const sodOk = a.sodioMedio < 2000;
  const satOk = a.pctKcalGordSat == null ? null : a.pctKcalGordSat < 10;
  const transOk = a.gordTransMediaG == null ? null : a.gordTransMediaG <= 0.2;
  const novaOk = a.novaPctKcal == null ? null : a.novaPctKcal < 15;
  const fibOk = a.fibraMedia >= 25;
  const plOk = a.plantasSemanaEst >= 30;
  const trocas = [...(iaNutriCache?.trocas || []), ...(a.trocasLocais || [])].slice(0, 6);
  return `
    <div class="seg" role="group" aria-label="Período da análise" style="margin-bottom:0">
      <button type="button" data-per="7" aria-pressed="${periodoSaude === 7}">Últimos 7 dias</button>
      <button type="button" data-per="30" aria-pressed="${periodoSaude === 30}">Últimos 30 dias</button>
    </div>

    <div class="nt-hero">
      <div class="nt-hero-top">
        <b class="num">${a.qualidadeMedia != null ? `${a.qualidadeMedia}/100` : '—'}</b>
        <span>qualidade média (${a.nDias} ${a.nDias === 1 ? 'dia' : 'dias'})</span>
      </div>
      <div class="nt-acoes-linha" style="grid-template-columns:1fr">
        <button type="button" class="tr-btn-largo forte" data-nutri-ia>${ic('sparkles', 'p')} Revisão crítica com Saúde IA</button>
      </div>
    </div>

    ${a.alertasExames?.length ? `<section class="nt-dicas nt-ex-alerta">
      <b>Exames em atenção</b>
      ${a.alertasExames.slice(0, 4).map((e) => `<p>• <b>${esc(e.titulo)}</b> (${fmtNum(e.valor)} ${esc(e.unidade)}): ${esc(e.acao)}</p>`).join('')}
      <a href="#corpo?aba=exames" class="nt-link-sub">Ver todos os exames</a>
    </section>` : ''}

    ${iaNutriCache ? `<section class="nt-dicas">
      <b>Parecer crítico da IA (${periodoSaude} dias)</b>
      <p>${esc(iaNutriCache.resumo)}</p>
      ${iaNutriCache.pontosFortes.length ? `<p><b>Pontos fortes:</b> ${iaNutriCache.pontosFortes.map(esc).join(' · ')}</p>` : ''}
      ${iaNutriCache.ajustes.length ? `<p><b>Ajustes prioritários:</b> ${iaNutriCache.ajustes.map(esc).join(' · ')}</p>` : ''}
      ${iaNutriCache.incluir.length ? `<p><b>Vale incluir:</b> ${iaNutriCache.incluir.map(esc).join(', ')}</p>` : ''}
    </section>` : ''}

    <div class="nt-kpis">
      <div class="nt-kpi">
        <b>${fmtNum(a.sodioMedio)} mg</b>
        <span>Sódio médio / dia</span>
        <small class="${sodOk ? '' : 'atencao'}">${sodOk ? 'Dentro (< 2.000 mg)' : 'Acima (OMS < 2 g)'}</small>
      </div>
      <div class="nt-kpi">
        <b>${a.pctKcalGordSat != null ? `${fmtNum(a.pctKcalGordSat)}%` : '—'}</b>
        <span>Gord. saturada (% kcal)</span>
        <small class="${satOk === false ? 'atencao' : ''}">${satOk == null ? 'Sem dados nos itens' : satOk ? 'Ótima (< 10% kcal)' : 'Alta (alvo < 10%)'}</small>
      </div>
      <div class="nt-kpi">
        <b>${a.gordTransMediaG != null ? `${fmtNum(a.gordTransMediaG)} g` : '—'}</b>
        <span>Gordura trans / dia</span>
        <small class="${transOk === false ? 'atencao' : ''}">${transOk == null ? 'Sem dados nos itens' : transOk ? 'OK (≈ 0 g)' : 'Evitar (alvo ≈ 0)'}</small>
      </div>
      <div class="nt-kpi">
        <b>${a.novaPctKcal != null ? `${fmtNum(a.novaPctKcal)}%` : '—'}</b>
        <span>Ultraprocessados (NOVA 4)</span>
        <small class="${novaOk === false ? 'atencao' : ''}">${novaOk == null ? 'Disponível nos rótulos lidos' : novaOk ? 'Baixo (< 15% kcal)' : 'Reduzir (Guia Alimentar)'}</small>
      </div>
      <div class="nt-kpi">
        <b>${fmtNum(a.fibraMedia)} g</b>
        <span>Fibra / dia (${fmtNum(a.fibraPor1000)}/1k kcal)</span>
        <small class="${fibOk ? '' : 'atencao'}">${fibOk ? 'Na meta (25–38 g)' : 'Abaixo (meta 25–38 g)'}</small>
      </div>
      <div class="nt-kpi">
        <b>${fmtNum(a.plantasSemanaEst)} / 30</b>
        <span>${periodoSaude <= 7 ? 'Plantas diferentes na semana' : 'Plantas / sem (estim.)'}</span>
        <small class="${plOk ? '' : 'atencao'}">${plOk ? 'Ótima diversidade' : `Faltam ${Math.max(0, 30 - Math.round(a.plantasSemanaEst))} para a meta`}</small>
      </div>
      <div class="nt-kpi">
        <b>${a.protMediaRef != null ? `${fmtNum(a.protMediaRef)} g` : '—'}</b>
        <span>Proteína / refeição${a.protPorKgDia != null ? ` (${fmtNum(a.protPorKgDia)} g/kg/d)` : ''}</span>
        <small class="${a.pctProtRef != null && a.pctProtRef < 65 ? 'atencao' : ''}">${a.pctProtRef != null ? `${a.pctProtRef}% ≥ ${a.alvoProtRefMin} g (0,3 g/kg)` : 'Alvo 0,3–0,4 g/kg/ref.'}</small>
      </div>
      <div class="nt-kpi">
        <b>${a.aguaMediaMl ? `${fmtNum(Math.round(a.aguaMediaMl / 100) / 10)} L` : '—'}</b>
        <span>Água / meta ${fmtNum(Math.round(a.aguaMetaMl / 100) / 10)} L</span>
        <small class="${a.aguaMediaMl && a.aguaMediaMl < a.aguaMetaMl * 0.85 ? 'atencao' : ''}">${a.aguaMediaMl ? 'Base EFSA (líquidos)' : 'Sem registro de água'}</small>
      </div>
    </div>

    ${trocas.length ? `<div class="tr-sec-h"><h2>Trocar isto por aquilo</h2><span class="mudo">${iaNutriCache?.trocas?.length ? 'IA + período' : 'Automático'}</span></div>
      <div class="tr-grupo">${trocas.map((tr) => `<div class="nt-troca">
        <div class="nt-troca-linha"><span class="nt-troca-tirar">${esc(tr.tirar)}</span><span class="nt-troca-colocar">${esc(tr.colocar)}</span></div>
        <small class="mudo">${esc(tr.motivo)}</small>
      </div>`).join('')}</div>` : ''}

    <section class="nt-dicas">
      <b>Diagnóstico rápido do período</b>
      ${a.dicas.map((d) => `<p>• ${esc(d)}</p>`).join('')}
    </section>

    <div class="tr-sec-h"><h2>Razões nutricionais</h2><span class="mudo">Faixa ótima</span></div>
    <div class="tr-grupo">
      ${calcularRazoesClinicas(a).map((rz) => `<div class="nt-razao">
        <div class="nt-razao-top"><b>${esc(rz.nome)}</b><span>${rz.valor != null ? `${fmtNum(rz.valor)}${rz.sufixo}` : '—'}</span></div>
        <div class="nt-dial"><span class="nt-dial-zona" style="left:${rz.faixaIni}%;width:${rz.faixaFim - rz.faixaIni}%"></span>${rz.valor != null ? `<span class="nt-dial-ponto ${rz.status}" style="left:${rz.pct}%"></span>` : ''}</div>
        <small>${esc(rz.otimoTxt)}</small>
      </div>`).join('')}
    </div>

    ${(() => {
      const orac = oraculoNutrientes(a.lacunas, baseAlim, { n: 5 });
      if (!orac.length) return '';
      return `<div class="tr-sec-h"><h2>Oráculo de nutrientes</h2><span class="mudo">Resolve várias lacunas</span></div>
      <div class="tr-grupo">${orac.map((o) => `<div class="nt-oraculo-item">
        <div class="nt-oraculo-info">
          <b>${esc(o.nome.split(',').slice(0, 2).join(','))}</b>
          <small>${o.kcal100} kcal/100 g · ${o.coberturas.map((c) => `${esc(c.nome.replace(/\s*\(.*\)/, '').replace(/^Vitamina /, 'Vit. '))} +${c.pct100g}%`).join(' · ')}</small>
        </div>
        <div class="nt-oraculo-acoes">
          <button type="button" class="tr-cel-acao" data-add-sug="${esc(o.id)}">+ Lista</button>
          <button type="button" class="tr-cel-acao" data-lancar-orac="${esc(o.id)}">100 g</button>
        </div>
      </div>`).join('')}</div>`;
    })()}

    <div class="tr-sec-h"><h2>Micronutrientes (média vs DRI)</h2></div>
    ${a.cobertura < 0.3 ? `<p class="mudo" style="margin:0 4px;font-size:var(--fs-13)">Cobertura baixa de micronutrientes neste período — use alimentos da base TACO/TBCA para preencher as vitaminas e minerais.</p>` : ''}
    <div class="tr-grupo">
      ${a.micros.map((m) => `<div class="nt-micro">
        <div class="nt-micro-top"><b>${esc(m.nome)}</b><span>${fmtMicro(m.media)} / ${fmtMicro(m.ref)} ${m.un} (${m.pct}%)</span></div>
        <div class="nt-bar ${m.status === 'baixo' ? 'baixo' : ''}"><i style="width:${Math.min(100, m.pct)}%"></i></div>
      </div>`).join('')}
    </div>

    ${a.topAlimentos.length ? `<div class="tr-sec-h"><h2>O que você mais comeu</h2></div>
      <div class="tr-grupo">${a.topAlimentos.map((x) => `<div class="tr-cel sem-ic">
        <span class="tr-cel-txt"><b>${esc(x.nome)}</b><small>${x.vezes}× no período</small></span>
        <span class="tr-cel-fim">${fmtKcal(x.kcalDia)} kcal/dia</span>
      </div>`).join('')}</div>` : ''}
  `;
}

// ---------- Sub-aba 4: Compras Inteligentes ----------

function renderCompras() {
  const { faltando, sugeridosSaude } = sugerirComprasInteligentes(itensDespensa, analiseAtual?.lacunas || [], baseAlim);
  const compIA = iaComprasCache;
  return `
    <div class="nt-hero">
      <div class="nt-hero-top">
        <b class="num">${faltando.length + sugeridosSaude.length}</b>
        <span>itens na lista inteligente</span>
      </div>
      <div class="nt-acoes-linha">
        <button type="button" class="tr-btn-largo forte" data-compras-ia>${ic('sparkles', 'p')} Analisar despensa</button>
        <button type="button" class="tr-btn-largo" data-copiar-lista>${ic('copy', 'p')} Copiar WhatsApp</button>
      </div>
    </div>

    ${compIA ? `<section class="nt-dicas">
      <b>Análise crítica da despensa (IA)</b>
      <p>${esc(compIA.resumo)}</p>
    </section>
    ${compIA.manter.length ? `<div class="tr-sec-h"><h2>Manter</h2><span class="mudo">${compIA.manter.length}</span></div>
      <div class="tr-grupo">${compIA.manter.map((x) => `<div class="tr-cel sem-ic"><div class="tr-cel-txt"><b>${esc(x.nome)}</b><small>${esc(x.motivo)}</small></div><span class="nt-status tem">Manter</span></div>`).join('')}</div>` : ''}
    ${compIA.trocar.length ? `<div class="tr-sec-h"><h2>Trocar</h2><span class="mudo">${compIA.trocar.length}</span></div>
      <div class="tr-grupo">${compIA.trocar.map((x) => `<div class="nt-troca">
        <div class="nt-troca-linha"><span class="nt-troca-tirar">${esc(x.item)}</span><span class="nt-troca-colocar">${esc(x.por)}</span></div>
        <small class="mudo">${esc(x.motivo)}</small>
      </div>`).join('')}</div>` : ''}
    ${compIA.evitar.length ? `<div class="tr-sec-h"><h2>Evitar</h2><span class="mudo">${compIA.evitar.length}</span></div>
      <div class="tr-grupo">${compIA.evitar.map((x) => `<div class="tr-cel sem-ic"><div class="tr-cel-txt"><b>${esc(x.nome)}</b><small>${esc(x.motivo)}</small></div><span class="nt-status acabou">Evitar</span></div>`).join('')}</div>` : ''}
    ${compIA.comprar.length ? `<div class="tr-sec-h"><h2>Vale comprar</h2><span class="mudo">${compIA.comprar.length}</span></div>
      <div class="tr-grupo">${compIA.comprar.map((x) => `<div class="tr-cel sem-ic">
        <div class="tr-cel-txt"><b>${esc(x.nome)}</b><small>${esc(x.motivo)}</small></div>
        <button type="button" class="tr-cel-acao" data-add-nome="${esc(x.nome)}">+ Lista</button>
      </div>`).join('')}</div>` : ''}` : ''}

    <div class="tr-sec-h"><h2>Repor na despensa</h2><span class="mudo">${faltando.length}</span></div>
    <div class="tr-grupo">
      ${faltando.length ? faltando.map((it) => `<div class="tr-cel sem-ic">
        <div class="tr-cel-txt"><b>${esc(it.nome)}</b><small>${esc(it.categoria)} · ${STATUS_ROTULO[it.status]}</small></div>
        <button type="button" class="tr-cel-acao" data-comprei="${esc(it.id)}">Comprei</button>
      </div>`).join('') : '<div class="tr-vazio">Tudo em dia na despensa! Marque itens como “Acabando” para aparecerem aqui.</div>'}
    </div>

    <div class="tr-sec-h"><h2>Vale a pena comprar (saúde)</h2><span class="mudo">${sugeridosSaude.length}</span></div>
    <div class="tr-grupo">
      ${sugeridosSaude.length ? sugeridosSaude.map((s) => `<div class="tr-cel sem-ic">
        <div class="tr-cel-txt"><b>${esc(s.nome.split(',').slice(0, 2).join(','))}</b><small>${esc(s.motivo)}</small></div>
        <button type="button" class="tr-cel-acao" data-add-sug="${esc(s.id)}">+ Despensa</button>
      </div>`).join('') : '<div class="tr-vazio">Seus micronutrientes estão bem cobertos ou ainda faltam registros da semana.</div>'}
    </div>
  `;
}

// ---------- Eventos e folhas ----------

function ligarEventos() {
  const bInp = $('#nt-busca', telaEl);
  if (bInp) bInp.oninput = (e) => {
    buscaDesp = e.target.value;
    const lista = $('#nt-desp-lista', telaEl);
    if (lista) lista.innerHTML = renderListaDespensa();
  };
  const chefSel = $('#nt-chef-ref', telaEl);
  if (chefSel) chefSel.onchange = (e) => { chefRefSel = e.target.value; iaChefCache = null; desenhar(); };
  telaEl.onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      const ed = e.target.closest('[data-editar-item]');
      if (ed) { e.preventDefault(); folhaItemDespensa(itensDespensa.find((x) => x.id === ed.dataset.editarItem)); }
    }
  };

  telaEl.onclick = async (e) => {
    const ab = e.target.closest('[data-aba]');
    if (ab) { abaAtual = ab.dataset.aba; return desenhar(); }
    const per = e.target.closest('[data-per]');
    if (per) { periodoSaude = Number(per.dataset.per); iaNutriCache = null; await calcularSaude(periodoSaude); return desenhar(); }
    const st = e.target.closest('[data-status]');
    if (st) {
      const it = itensDespensa.find((x) => x.id === st.dataset.status);
      if (!it) return;
      it.status = proximoStatus(it.status);
      await db.put('pantry', it.id, it);
      vibrar(8);
      return desenhar();
    }
    const ed = e.target.closest('[data-editar-item]');
    if (ed) return folhaItemDespensa(itensDespensa.find((x) => x.id === ed.dataset.editarItem));
    if (e.target.closest('[data-add-item]')) return folhaItemDespensa(null);
    if (e.target.closest('[data-foto-desp]')) return folhaFotoDespensa();
    if (e.target.closest('[data-chef-ia]')) return executarChefIA();
    if (e.target.closest('[data-nutri-ia]')) return executarNutriIA();
    if (e.target.closest('[data-compras-ia]')) return executarComprasIA();
    const lc = e.target.closest('[data-lancar-sug]');
    if (lc) return lancarSugestao(lc.dataset.lancarSug);
    const adNome = e.target.closest('[data-add-nome]');
    if (adNome) {
      const nome = adNome.dataset.addNome.trim();
      if (!nome) return;
      const existente = itensDespensa.find((x) => normalizar(x.nome) === normalizar(nome));
      if (existente) {
        existente.status = 'acabando';
        await db.put('pantry', existente.id, existente);
        aviso(`${existente.nome} marcado como Acabando.`);
      } else {
        const novo = { id: `p-${uid()}`, nome, foodId: null, categoria: inferirCategoriaDespensa(nome), status: 'acabando', validade: '' };
        await db.put('pantry', novo.id, novo);
        aviso(`${nome} adicionado à lista.`);
      }
      await carregarDespensa();
      return desenhar();
    }
    const cp = e.target.closest('[data-comprei]');
    if (cp) {
      const it = itensDespensa.find((x) => x.id === cp.dataset.comprei);
      if (!it) return;
      it.status = 'tem';
      await db.put('pantry', it.id, it);
      aviso(`${it.nome} marcado como Tenho na despensa.`);
      return desenhar();
    }
    const adS = e.target.closest('[data-add-sug]');
    if (adS) {
      const f = baseAlim.find((x) => x.id === adS.dataset.addSug);
      if (!f) return;
      const nomeCurto = f.nome.split(',')[0].trim();
      const existente = itensDespensa.find((x) => x.foodId === f.id || normalizar(x.nome) === normalizar(nomeCurto));
      if (existente) {
        existente.status = 'acabando';
        await db.put('pantry', existente.id, existente);
        aviso(`${existente.nome} já estava na despensa — marcado como Acabando.`);
      } else {
        const novo = { id: `p-${uid()}`, nome: nomeCurto, foodId: f.id, categoria: inferirCategoriaDespensa(f.nome, f.grupo), status: 'acabando', validade: '' };
        await db.put('pantry', novo.id, novo);
        aviso(`${novo.nome} adicionado à lista/despensa.`);
      }
      const seqNav = telaEl?.dataset?.navSeq || '';
      await carregarDespensa();
      if (seqNav && telaEl?.dataset?.navSeq !== seqNav) return;
      return desenhar();
    }
    const lcO = e.target.closest('[data-lancar-orac]');
    if (lcO) {
      const f = baseAlim.find((x) => x.id === lcO.dataset.lancarOrac);
      if (!f) return;
      const hoje = chaveData();
      const refId = refeicaoPeloHorario();
      const nomeRef = estado.config.refeicoes.find((r) => r.id === refId)?.nome || 'Refeição';
      const antes = await lerDia(hoje);
      await gravarDia(adicionarItem(antes, refId, nomeRef, criarItem(f, 100)));
      await calcularSaude(periodoSaude);
      aviso(`100 g de ${f.nome.split(',')[0]} lançado em ${nomeRef}.`, { acao: async () => { await gravarDia(antes); await calcularSaude(periodoSaude); desenhar(); } });
      return desenhar();
    }
    if (e.target.closest('[data-copiar-lista]')) {
      const { faltando, sugeridosSaude } = sugerirComprasInteligentes(itensDespensa, analiseAtual?.lacunas || [], baseAlim);
      const linhas = ['*Lista de compras — Dieta*'];
      if (faltando.length) linhas.push('', '*Repor*', ...faltando.map((i) => `[ ] ${i.nome} (${STATUS_ROTULO[i.status]})`));
      if (sugeridosSaude.length) linhas.push('', '*Recomendados para saúde*', ...sugeridosSaude.map((s) => `[ ] ${s.nome.split(',').slice(0, 2).join(',')} — ${s.motivo}`));
      try { await navigator.clipboard.writeText(linhas.join('\n')); aviso('Lista copiada para colar no WhatsApp.'); }
      catch { aviso('Não foi possível copiar automaticamente.'); }
    }
  };
}

function folhaItemDespensa(existente) {
  const it = existente ? { ...existente } : { id: `p-${uid()}`, nome: '', foodId: null, categoria: 'Proteínas', status: 'tem', validade: '' };
  const p = abrirFolha(existente ? 'Editar item' : 'Adicionar à despensa', `
    <div class="tr-campo-linha"><label for="dp-nome">Alimento</label><input id="dp-nome" type="text" value="${esc(it.nome)}" placeholder="Ex.: Peito de frango, Aveia, Banana"></div>
    <div id="dp-sugs" class="tr-chips-scroll" style="margin-top:-4px"></div>
    <div class="tr-grid-2">
      <div class="tr-campo-linha"><label for="dp-cat">Categoria</label><select id="dp-cat">${CATEGORIAS_DESPENSA.map((c) => `<option ${c === it.categoria ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
      <div class="tr-campo-linha"><label for="dp-st">Status</label><select id="dp-st">${Object.entries(STATUS_ROTULO).map(([k, v]) => `<option value="${k}" ${k === it.status ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    </div>
    <div class="tr-campo-linha"><label for="dp-val">Validade (opcional)</label><input id="dp-val" type="date" value="${esc(it.validade || '')}"></div>
    <button type="button" class="tr-btn-largo forte" data-salvar>Salvar item</button>
    ${existente ? '<button type="button" class="tr-btn-largo perigo" style="margin-top:8px" data-apagar>Remover</button>' : ''}`);

  const inpNome = $('#dp-nome', p);
  inpNome.oninput = () => {
    const q = inpNome.value.trim();
    const box = $('#dp-sugs', p);
    if (q.length < 2 || !indiceAlim.length) { box.innerHTML = ''; return; }
    const hits = buscar(indiceAlim, q).slice(0, 4);
    box.innerHTML = hits.map((f) => `<button type="button" class="tr-pilula azul" data-fid="${esc(f.id)}">${esc(f.nome.split(',')[0])}</button>`).join('');
    box.querySelectorAll('[data-fid]').forEach((b) => {
      b.onclick = () => {
        const f = baseAlim.find((x) => x.id === b.dataset.fid);
        if (!f) return;
        it.foodId = f.id;
        inpNome.value = f.nome.split(',')[0].trim();
        $('#dp-cat', p).value = inferirCategoriaDespensa(f.nome, f.grupo);
        box.innerHTML = '';
      };
    });
  };
  $('[data-salvar]', p).onclick = async () => {
    const seqNav = telaEl?.dataset?.navSeq || '';
    it.nome = inpNome.value.trim();
    if (!it.nome) return aviso('Informe o nome do alimento.');
    it.categoria = $('#dp-cat', p).value;
    it.status = $('#dp-st', p).value;
    it.validade = $('#dp-val', p).value || '';
    await db.put('pantry', it.id, it);
    await carregarDespensa();
    if (seqNav && telaEl?.dataset?.navSeq !== seqNav) return;
    fecharFolha();
    desenhar();
  };
  const ap = $('[data-apagar]', p);
  if (ap) ap.onclick = async () => {
    const seqNav = telaEl?.dataset?.navSeq || '';
    await db.del('pantry', it.id);
    await carregarDespensa();
    if (seqNav && telaEl?.dataset?.navSeq !== seqNav) return;
    fecharFolha();
    desenhar();
    aviso(`${it.nome} removido`, { acao: async () => { await db.put('pantry', it.id, it); await carregarDespensa(); desenhar(); } });
  };
}

async function folhaFotoDespensa() {
  if (!(await motorIA({ comImagem: true }))) {
    return aviso('Cadastre uma chave gratuita do Gemini ou configure a Ponte Privada em Configurações › IA.');
  }
  const seqNav = telaEl?.dataset?.navSeq || '';
  const p = abrirFolha('Foto da geladeira ou despensa', `
    <p class="mudo" style="margin-top:0">Tire uma foto aberta da geladeira, armário ou compras para cadastrar vários itens de uma vez.</p>
    <div class="grade2"><label class="btn prim">${ic('camera', 'p')} Câmera<input type="file" accept="image/*" capture="environment" hidden></label>
      <label class="btn">${ic('upload', 'p')} Galeria<input type="file" accept="image/*" hidden></label></div>
    <div id="fd-st" class="mudo" style="margin-top:10px"></div>`, { foco: false });
  p.querySelectorAll('input[type=file]').forEach((inp) => {
    inp.onchange = async () => {
      const arq = inp.files?.[0];
      if (!arq) return;
      $('#fd-st', p).textContent = 'Identificando alimentos na foto…';
      try {
        const blob = await comprimir(arq);
        const res = await escanearDespensaFoto([blob]);
        if (!res.itens.length) { $('#fd-st', p).textContent = res.obs || 'Nenhum alimento identificado.'; return; }
        const nomesVistos = new Set(itensDespensa.map((x) => normalizar(x.nome)));
        let adicionados = 0;
        for (const it of res.itens) {
          const nk = normalizar(it.nome);
          if (!nk || nomesVistos.has(nk)) continue;
          nomesVistos.add(nk);
          const id = `p-${uid()}`;
          await db.put('pantry', id, { id, nome: it.nome, foodId: null, categoria: it.categoria, status: it.status, validade: '' });
          adicionados += 1;
        }
        await carregarDespensa();
        if (seqNav && telaEl?.dataset?.navSeq !== seqNav) return;
        fecharFolha();
        aviso(`${adicionados} ${adicionados === 1 ? 'item adicionado' : 'itens adicionados'} à despensa.`);
        desenhar();
      } catch (err) {
        $('#fd-st', p).textContent = err.message || 'Erro ao analisar a foto.';
      }
    };
  });
}

async function executarChefIA() {
  if (!(await motorIA())) return aviso('Configure Gemini (grátis) ou Ponte Privada em Configurações › IA.');
  const btn = telaEl.querySelector('[data-chef-ia]');
  if (btn) { btn.disabled = true; btn.textContent = 'Pensando nas melhores opções…'; }
  try {
    const hoje = chaveData();
    const [dia, peso, ws] = await Promise.all([lerDia(hoje), pesoAtual(), db.getAll('workouts').catch(() => [])]);
    const meta = metaDoDia(estado.metas, hoje, peso, { treino: diaTeveTreino(dia, hoje, ws) });
    const tot = totalDia(dia);
    const { dist, ref, rest, alvo } = contextoChef(dia, meta, tot);
    const exAtencao = (analiseAtual?.alertasExames || []).map((e) => `${e.titulo}: ${e.valor} ${e.unidade} (${e.acao})`);
    iaChefCache = await sugerirChefIA({
      restante: rest,
      metaRefeicao: alvo.cheia.kcal >= 100 ? alvo.cheia : rest,
      distribuicao: dist,
      despensa: itensDespensa,
      lacunasMicros: analiseAtual?.lacunas || [],
      refeicao: ref?.nome || 'próxima refeição',
      exames: exAtencao.length ? exAtencao : null,
    });
    desenhar();
  } catch (err) {
    aviso(err.message || 'Erro ao gerar sugestões.');
    desenhar();
  }
}

async function executarComprasIA() {
  if (!(await motorIA())) return aviso('Configure Gemini (grátis) ou Ponte Privada em Configurações › IA.');
  const btn = telaEl.querySelector('[data-compras-ia]');
  if (btn) { btn.disabled = true; btn.textContent = 'Analisando despensa…'; }
  try {
    const [diaryRows, peso] = await Promise.all([db.getAll('diary').catch(() => []), pesoAtual().catch(() => 0)]);
    const dossie = montarDossieIntegrado({
      perfil: estado.perfil ? { ...estado.perfil, peso: peso || estado.perfil.peso } : null,
      metas: estado.metas,
      config: estado.config,
      dias: diaryRows,
      despensa: itensDespensa,
      exames: examesCache,
    });
    const exAtencao = (analiseAtual?.alertasExames || []).map((e) => `${e.titulo}: ${e.valor} ${e.unidade}`);
    iaComprasCache = await analisarComprasIA({
      despensa: itensDespensa,
      dossie,
      lacunas: analiseAtual?.lacunas || [],
      exames: exAtencao.length ? exAtencao : null,
    });
    desenhar();
  } catch (err) {
    aviso(err.message || 'Erro ao analisar despensa.');
    desenhar();
  }
}

async function executarNutriIA() {
  if (!(await motorIA())) return aviso('Configure Gemini (grátis) ou Ponte Privada em Configurações › IA.');
  const btn = telaEl.querySelector('[data-nutri-ia]');
  if (btn) { btn.disabled = true; btn.textContent = 'Analisando seu período…'; }
  try {
    const a = analiseAtual;
    iaNutriCache = await analiseNutricionistaIA({
      periodoDias: periodoSaude,
      diasRegistrados: a.nDias,
      qualidadeMedia: a.qualidadeMedia,
      kcalMedia: a.kcalMedia,
      protMedia: a.protMedia,
      protPorKgDia: a.protPorKgDia,
      protMediaRef: a.protMediaRef,
      pctRefeicoesNaMetaProteica: a.pctProtRef,
      fibraMediaG: a.fibraMedia,
      fibraPor1000kcal: a.fibraPor1000,
      sodioMedioMg: a.sodioMedio,
      razaoPotassioSodio: a.razaoKNa,
      gordSatMediaG: a.gordSatMediaG,
      pctKcalGordSat: a.pctKcalGordSat,
      gordTransMediaG: a.gordTransMediaG,
      ultraprocessadosNova4PctKcal: a.novaPctKcal,
      itensUltraprocessados: a.itensUltraprocessados,
      plantasUnicas: a.plantasUnicas,
      plantasSemanaEst: a.plantasSemanaEst,
      aguaMediaMl: a.aguaMediaMl,
      aguaMetaEfsaMl: a.aguaMetaMl,
      alertasExames: (a.alertasExames || []).map((e) => `${e.titulo}: ${e.valor} ${e.unidade} (${e.acao})`),
      lacunas: a.lacunas.map((l) => `${l.nome}: ${l.pct}% da referência`),
      alimentosMaisComidos: a.topAlimentos.map((x) => `${x.nome} (${x.vezes}x)`),
    });
    desenhar();
  } catch (err) {
    aviso(err.message || 'Erro na revisão nutricional.');
    desenhar();
  }
}

async function lancarSugestao(chave) {
  const [origem, idxStr] = chave.split(':');
  const idx = Number(idxStr);
  const hoje = chaveData();
  const [dia, peso, ws] = await Promise.all([lerDia(hoje), pesoAtual(), db.getAll('workouts').catch(() => [])]);
  const meta = metaDoDia(estado.metas, hoje, peso, { treino: diaTeveTreino(dia, hoje, ws) });
  const tot = totalDia(dia);
  const { ref, rest, alvo } = contextoChef(dia, meta, tot);
  let sug = null;
  if (origem === 'ia') sug = iaChefCache?.[idx];
  else {
    sug = sugerirRefeicoesDespensa(alvo.cheia.kcal >= 100 ? alvo.cheia : rest, itensDespensa, baseAlim, { n: 3 })[idx];
  }
  if (!sug?.itens?.length) return;
  const refId = ref?.id || refeicaoPeloHorario();
  const nomeRef = ref?.nome || estado.config.refeicoes.find((r) => r.id === refId)?.nome || 'Refeição';
  const antes = dia;
  let d = antes;
  for (const x of sug.itens) {
    const item = x.food
      ? criarItem(x.food, Math.round(x.g || 100))
      : { ...criarItemRapido({ nome: `${x.nome} (≈${fmtNum(Math.round(x.g || 100))} g)`, kcal: x.kcal, prot: x.prot, carb: x.carb, gord: x.gord, fibra: x.fibra ?? null, sodio_mg: null }), fonte: 'Chef IA' };
    d = adicionarItem(d, refId, nomeRef, item);
  }
  await gravarDia(d);
  await desenhar();
  aviso(`"${sug.titulo}" lançado em ${nomeRef}.`, { acao: async () => { await gravarDia(antes); await desenhar(); aviso('Lançamento desfeito.'); } });
}
