// views/diario.js — tela inicial: navegação por dia, anel de calorias, macros e refeições.

import { estado, lerDia, gravarDia, pesoAtual, datasComRegistro } from '../state.js';
import { ic } from '../icones.js';
import { db } from '../db.js';
import { totalAgua, AGUA_PADRAO, metaAguaAtual } from './reg-agua.js';
import { atualizarClimaHoje } from '../clima.js';
import { aplicarLayout, botaoOrganizar, ligarArrastarBlocos } from '../layout.js';
import { metaDoDia } from '../goals.js';
import { totalDia, totalRefeicao, refeicoesDoDia, removerItem, moverItem, alterarQuantidade, substituirItem,
  criarItemRapido, adicionarItem, copiarPara, criarItem, lancarSalva, ETIQUETAS, ehTreino, ehPlantao,
  DORES_ARTICULARES, FASES_CICLO, normalizarProntidao, calcularPulsosProteicos, recorrentesDoDia, criarItemDeRecorrente,
  diaTeveTreino, alvoProteinaRefeicao, linhaDoTempo, confirmarPlanejado,
  verificarSodioAlto, mensagemAlertaSodio } from '../diary.js';
import { avisoKcalMacros, registrarRecente } from '../custom.js';
import { diasSemBackup } from '../backup.js';
import { contagemDoDia } from '../photos.js';
import { topo, esc, ICONES, iconeRef, $, aviso, abrirFolha, fecharFolha, confirmar, vibrar, esqueleto, talvezDica } from '../ui.js';
import { situacaoDia, saldoSemanal } from '../progress.js';
import { microsMaisDistantes } from '../micros.js';
import { lerEquivalentesKv, obterRegistroEquivalente } from '../micros.js';
import { textoTagOrigensMicros, autoLigarEquivalentesFaltantes } from './micros-ui.js';
import { qualidadeDia } from '../nutricao.js';
import { plantasDaSemana } from '../nutri-plus.js';
import { carregarBase } from '../foods.js';
import { estadoVazio } from '../vazio.js';
import { chaveData, somarDias, fmtData, fmtKcal, fmtG, fmtNum, lerNumero, uid, DIAS_SEMANA, DIAS_CURTOS, diaSemana, idadeEm } from '../utils.js';
import { pendenteToque } from '../drive.js';
import { syncNovoDisponivel } from '../sync-rede.js';
import { folhaOQueComer, diariosRecentes, contextoSuspeito, primeiraSugestao, lancarCombo, lancarOpcaoIA, consultarComerAgoraIA, refeicaoPeloHorario } from './sugestao.js';
import { refeicaoDeSempre, avaliarSuspeito } from '../inteligencia.js';
import { CHAVE_RASCUNHO_ROTULO, limparRascunhoRotulo, removerRascunhoMidia, lerRascunhosMidia } from '../ia.js';
import { bannersRascunhosIAHtml, retomarRascunhoMidia } from './foto-ia.js';
import { folhaNovoRecorrente, folhaGerenciarRecorrentes } from './recorrentes-ui.js';

// Carregados só quando usados (abrir o Diário fica mais leve: orçamento de JS inicial do Pacote 16)
const sob = (mod, nome) => async (...a) => (await import(mod))[nome](...a);
const detalheDia = sob('./detalhe-dia.js', 'detalheDia'), painelRefeicao = sob('./detalhe-dia.js', 'painelRefeicao');
const abrirScanner = sob('./scanner.js', 'abrirScanner'), folhaQuantidade = sob('./quantidade.js', 'folhaQuantidade');
const folhaFotos = sob('./fotos.js', 'folhaFotos'), enviarAgora = sob('./drive-ui.js', 'enviarAgora');
const folhaFotoIA = sob('./foto-ia.js', 'folhaFotoIA'), folhaCardapioIA = sob('./foto-ia.js', 'folhaCardapioIA'), folhaRotulo = sob('./foto-ia.js', 'folhaRotulo');
const folhaSalvarRefeicao = sob('./salvas.js', 'folhaSalvarRefeicao'), folhaSalvas = sob('./salvas.js', 'folhaSalvas');
const talvezTour = () => { if (!estado.config.tourVisto) import('./tour.js').then((m) => m.talvezTour()); };
const diasDesdeUltima = () => import('./reg-dobras.js').then((m) => m.diasDesdeUltima());
const idadePerfil = (p) => (p.nascimento ? idadeEm(p.nascimento) : p.idade);

let tela, dia, meta, fotosCont = {}, ignorarClique = false, alvoProtRef = 0, chips = {}, agoraRestante = null, anelAntes = null;
let idsAntes = null, novos = new Set(), treinouNoDia = false;

const fmtMicro = (v) => fmtNum(v >= 100 ? Math.round(v) : v >= 10 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100);

export async function render(t) {
  tela = t;
  // ações por endereço (folha do "+", atalhos e rotinas do Android): #diario?acao=rapida | acao=agua[&ml=500]
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  const acao = q.get('acao');
  if (acao) { history.replaceState(null, '', '#diario'); estado.dataAtual = chaveData(); }
  await desenhar();
  if (acao === 'rapida') folhaRapida(null, refeicaoPeloHorario());
  else if (acao === 'agua') await adicionarAgua(lerNumero(q.get('ml') || '') || null);
  else talvezTour();
}

/** Soma água no dia aberto (copo padrão ou `ml`), com desfazer. */
async function adicionarAgua(ml = null) {
  const ag = { ...AGUA_PADRAO, ...(estado.config.agua || {}) };
  const v = ml > 0 && ml <= 5000 ? ml : ag.copoMl;
  const r = (await db.get('water', estado.dataAtual)) || { itens: [] };
  r.itens.push({ ts: Date.now(), ml: v });
  await db.put('water', estado.dataAtual, r);
  vibrar(10);
  await desenhar();
  aviso(`+${fmtNum(v)} ml de água`, { acao: async () => { r.itens.pop(); await db.put('water', estado.dataAtual, r); desenhar(); } });
}

function rotuloData(chave) {
  const hoje = chaveData();
  if (chave === hoje) return 'Hoje';
  if (chave === somarDias(hoje, -1)) return 'Ontem';
  if (chave === somarDias(hoje, 1)) return 'Amanhã';
  return `${DIAS_SEMANA[diaSemana(chave)].slice(0, 3)}, ${fmtData(chave)}`;
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

function desenharTopo() {
  const c = estado.dataAtual, hoje = chaveData();
  const [y, m, d] = c.split('-').map(Number);
  topo(`<button class="ico" data-dia="-7" aria-label="Semana anterior">${ICONES.voltar}</button>
    <button class="data-btn" aria-label="Escolher data no calendário">${esc(rotuloData(c))}<small>${d} de ${MESES[m - 1]}${y !== new Date().getFullYear() ? ' de ' + y : ''}</small>
      <input type="date" value="${c}" aria-label="Calendário" tabindex="-1"></button>
    ${c !== hoje ? '<button class="btn peq suave" data-hoje>Hoje</button>' : ''}
    <button class="ico" data-dia="7" aria-label="Próxima semana">${ICONES.avancar}</button>`);
  const tp = $('#topo');
  tp.onclick = (e) => {
    const b = e.target.closest('button');
    if (b?.dataset.dia) mudarDia(somarDias(estado.dataAtual, Number(b.dataset.dia)));
    else if (b && 'hoje' in b.dataset) mudarDia(chaveData());
    else if (b?.classList.contains('data-btn')) { try { b.querySelector('input').showPicker(); } catch {} }
  };
  tp.querySelector('input[type=date]').onchange = (e) => e.target.value && mudarDia(e.target.value);
}

const SIT_ROTULO = { meta: 'na meta', acima: 'acima da meta', abaixo: 'abaixo da meta' };

/** Situação de cada dia passado da semana (cor do ponto, como o calendário do Progresso); hoje fica neutro. */
async function situacoesSemana(ini, ativos, peso, workouts = []) {
  const hoje = chaveData(), out = {};
  await Promise.all(Array.from({ length: 7 }, async (_, i) => {
    const c = somarDias(ini, i);
    if (!ativos.has(c) || c >= hoje) return;
    const d = c === estado.dataAtual ? dia : await lerDia(c);
    out[c] = situacaoDia({ tot: totalDia(d), meta: metaDoDia(estado.metas, c, peso, { treino: diaTeveTreino(d, c, workouts) }) });
  }));
  return out;
}

/** Faixa da semana (seg–dom) do dia aberto; o ponto indica registro e, nos dias passados, a aderência. */
function faixaSemana(ativos, sits) {
  const ini = somarDias(estado.dataAtual, -diaSemana(estado.dataAtual)), hoje = chaveData();
  return `<nav class="semana" data-bloco="semana" aria-label="Dias da semana">${Array.from({ length: 7 }, (_, i) => {
    const c = somarDias(ini, i), s = sits[c];
    return `<button data-ir="${c}" aria-pressed="${c === estado.dataAtual}" class="${ativos.has(c) ? 'tem' : ''} ${s || ''} ${c === hoje ? 'hoje' : ''}"
      aria-label="${DIAS_SEMANA[i]}, ${fmtData(c)}${s ? ', ' + SIT_ROTULO[s] : ativos.has(c) ? ', com registro' : ''}">
      <span class="d">${DIAS_CURTOS[i]}</span><span class="n">${Number(c.slice(8))}</span><span class="ponto"></span></button>`;
  }).join('')}</nav>`;
}

// ---------- Cartão-herói (páginas: calorias · macros · fibra, sódio e micros) ----------

const PAGINAS = ['Calorias', 'Macronutrientes', 'Fibra, sódio e micronutrientes'];
const lerPagina = () => { try { return Math.min(2, Math.max(0, Number(localStorage.getItem('heroiPag')) || 0)); } catch { return 0; } };

function barra(cls, nome, v, m, un = 'g', f = fmtG) {
  const pct = m > 0 ? Math.min((v / m) * 100, 100) : 0;
  return `<div class="barra ${cls} ${v > m * 1.0001 ? 'passou' : ''}"><div class="rot"><span>${nome}</span>
    <span class="num"><b>${f(v)}</b> / ${f(m)} ${un}</span></div><div class="trilho"><div class="enche" style="width:${pct}%"></div></div></div>`;
}

/** Anel de um macro com o consumido no centro e "faltam X g" embaixo. */
function anelMacro(cls, nome, v, m, tam) {
  const r = tam / 2 - 6, C = 2 * Math.PI * r, frac = m > 0 ? Math.min(v / m, 1) : 0, falta = m - v;
  return `<div class="mac ${cls}${falta < 0 ? ' passou' : ''}">
    <div class="mac-anel" style="width:${tam}px;height:${tam}px"><svg viewBox="0 0 ${tam} ${tam}" aria-hidden="true">
      <circle class="fundo" cx="${tam / 2}" cy="${tam / 2}" r="${r}"/>
      <circle class="valor" cx="${tam / 2}" cy="${tam / 2}" r="${r}" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - frac)}" style="--c:${C}"/></svg>
      <div class="centro"><b class="num">${fmtG(v)}</b><span class="num">/ ${fmtG(m)} g</span></div></div>
    <span class="mac-nome">${nome}</span>
    <span class="mac-falta num">${falta >= 0 ? `faltam <b>${fmtG(falta)} g</b>` : `<b>+${fmtG(-falta)} g</b> acima`}</span></div>`;
}

function htmlResumoExtras(tot) {
  const refs = refeicoesDoDia(dia, estado.config.refeicoes);
  const pulsos = calcularPulsosProteicos(dia, refs, { pesoKg: pesoDiaCache, metaProt: meta?.prot || 0 });
  const bolinhas = Array.from({ length: pulsos.metaPulsos }, (_, i) =>
    `<i class="pulso-dot${i < pulsos.atingidos ? ' on' : ''}" aria-hidden="true"></i>`).join('');
  const s = usado?.saldoSem || null;
  const saldoHtml = s && s.diasRegistrados > 0
    ? `<span class="res-extra-item saldo-sem">${ic('calendar-check', 'p')} <span>Semana: <b class="num">${s.kcalSaldo >= 0 ? '+' + fmtKcal(s.kcalSaldo) + ' no banco' : fmtKcal(Math.abs(s.kcalSaldo)) + ' acima'}</b> · P <b class="num">${s.protSaldo >= 0 ? '+' : ''}${fmtG(s.protSaldo)}g</b></span></span>`
    : '';
  return `<div class="resumo-extras" data-resumo-extras>
    <span class="res-extra-item" title="Refeições com pelo menos ${pulsos.limiarG} g de proteína (limiar de leucina)">
      ${ic('zap', 'p')} <span>Pulsos prot.: <b class="num">${pulsos.atingidos}/${pulsos.metaPulsos}</b> <small class="mudo">(≥${pulsos.limiarG}g)</small></span>
      <span class="pulsos-dots" aria-hidden="true">${bolinhas}</span>
    </span>
    ${saldoHtml}
  </div>`;
}

/** Páginas do carrossel. `so1`: só a 1ª (a que aparece); as outras entram logo depois da pintura (completarHeroi). */
function paginasHeroi({ tot, restante, frac, C }, so1 = false) {
  const p = estado.perfil || {};
  const pag1 = `<div class="resumo">
      <div class="anel ${restante < 0 ? 'excesso' : ''}">
        <svg viewBox="0 0 150 150" aria-hidden="true"><defs><linearGradient id="grad-anel" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="var(--acento)"/><stop offset="1" stop-color="var(--acento-forte)"/></linearGradient></defs>
          <circle class="fundo" cx="75" cy="75" r="64"/>
          <circle class="valor" cx="75" cy="75" r="64" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - (anelAntes?.frac ?? frac))}"/></svg>
        <div class="centro"><span class="grande num" data-anel-num>${fmtKcal(Math.abs(anelAntes?.restante ?? restante))}</span>
          <span class="mudo">${restante < 0 ? 'kcal acima' : 'restantes'}</span></div>
      </div>
      <div>${barra('prot', 'Proteína', tot.prot, meta.prot)}${barra('carb', 'Carboidrato', tot.carb, meta.carb)}${barra('gord', 'Gordura', tot.gord, meta.gord)}</div>
    </div>
    <div class="equacao num"><div><b>${fmtKcal(meta.kcal)} <small>kcal</small></b><span>Meta</span></div>
      <div><b>${fmtKcal(tot.kcal)} <small>kcal</small></b><span>Consumido</span></div>
      <div><b style="${restante < 0 ? 'color:var(--alerta)' : ''}">${restante < 0 ? '+' + fmtKcal(-restante) : fmtKcal(restante)} <small>kcal</small></b><span>${restante < 0 ? 'Acima' : 'Restante'}</span></div></div>
    ${htmlResumoExtras(tot)}`;
  if (so1) return [pag1, '', ''];
  const itensDia = Object.values(dia.refeicoes).flat();
  const micDe = (it) => it.por100?.mic || (it.foodId && baseCache?.porId.get(it.foodId)?.mic) || null;
  const micEstDe = (it) => it.por100?.micEstimado || (it.foodId && baseCache?.porId.get(it.foodId)?.microsEstimados) || null;
  const eqRegDe = (it) => obterRegistroEquivalente(it, eqMapaCache, baseCache);
  const micEqDe = (it) => eqRegDe(it)?.micEq || null;
  const micros = microsMaisDistantes(itensDia, p.sexo, idadePerfil(p) || 30, 3, micDe, micEstDe, micEqDe, eqRegDe);
  const tagMicros = micros.length ? textoTagOrigensMicros(micros[0].temEquivalente, micros[0].temEstimativa) : '';
  const pag2 = `<div class="macros-grandes">${anelMacro('prot', 'Proteína', tot.prot, meta.prot, 112)}
      <div class="macros-dir">${anelMacro('carb', 'Carboidrato', tot.carb, meta.carb, 76)}${anelMacro('gord', 'Gordura', tot.gord, meta.gord, 76)}</div></div>`;
  const foodById = customPorIdCache && baseCache?.porId
    ? new Map([...baseCache.porId, ...customPorIdCache])
    : (customPorIdCache || baseCache?.porId || null);
  const q = qualidadeDia(tot, meta, Object.values(dia.refeicoes).flat().filter((i) => !i.planejado), { sexo: p.sexo, idade: idadePerfil(p) || 30, foodById });
  const pl = usado?.plantasSem || null;
  const ultraRuins = q?.ultra?.pctRuins ?? q?.ultra?.pct;
  const ultraBons = q?.ultra?.pctBons || 0;
  const ultraTxt = ultraRuins != null ? `${fmtNum(ultraRuins)}%` : '—';
  const ultraCls = ultraRuins != null ? (ultraRuins >= 15 ? ' alerta' : ultraRuins < 10 ? ' ok' : '') : '';
  const plCls = pl ? (pl.plantasUnicas >= 30 ? ' ok' : '') : '';
  const pag3 = `${q ? `<div class="q-linha"><span>Qualidade do dia <span class="mudo">(heurística)</span></span><b class="q-${q.faixa.replace('ó', 'o').replace('é', 'e')}">${q.faixa} · ${q.nota}</b></div>` : ''}
    ${q || pl ? `<div class="q-extras num">
      ${q ? `<span class="q-chip${ultraCls}">Ultraprocessados ruins: <b>${ultraTxt}</b>${ultraBons > 0 ? ` <small>(+${fmtNum(ultraBons)}% boa comp.)</small>` : ''}</span>` : ''}
      ${pl ? `<span class="q-chip${plCls}">Plantas na semana: <b>${pl.plantasUnicas} / 30</b></span>` : ''}
    </div>` : ''}${barra('fibra', 'Fibra', tot.fibra, meta.fibra)}${barra('sodio', 'Sódio (limite)', tot.sodio_mg, meta.sodio, 'mg', fmtKcal)}
    ${micros.length ? `<p class="secao" style="margin:12px 0 6px">Mais longe da referência hoje${tagMicros ? ` <span class="${micros[0].temEquivalente ? 'micro-eq-tag' : 'micro-est-tag'}">${ic(micros[0].temEquivalente ? 'layers' : 'sparkles', 'p')} ${tagMicros}</span>` : ''}</p>
      ${micros.map((m) => barra(m.origem === 'estimado' ? 'micro est' : m.origem === 'equivalente' ? 'micro eq' : 'micro', m.nome, m.val, m.ref, m.un, (x) => fmtMicro(x))).join('')}
      ${micros[0].cobertura < 0.8 ? '<p class="mudo" style="margin:4px 0 0;font-size:var(--fs-12)">Parcial: há itens sem micronutrientes (adição rápida, rótulo).</p>' : ''}`
      : '<p class="mudo" style="margin:12px 0 0">Micronutrientes aparecem quando houver alimentos da TACO/TBCA no dia.</p>'}`;
  return [pag1, pag2, pag3];
}

function cartaoHeroi(ctx, so1 = false) {
  const pg = lerPagina();
  const pags = paginasHeroi(ctx, so1);
  return `<section class="card heroi" data-bloco="resumo" aria-roledescription="carrossel" aria-label="Resumo do dia">
    <div class="heroi-pags">${pags.map((h, i) => `<div class="heroi-pag" data-detalhe data-pag="${i}" role="button" tabindex="0"
      aria-label="${PAGINAS[i]}. Toque para ver os detalhes do dia.">${h}</div>`).join('')}</div>
    <div class="heroi-pontos" role="tablist">${PAGINAS.map((n, i) => `<button type="button" role="tab" data-ir-pag="${i}" aria-label="${n}" aria-selected="${i === pg}"></button>`).join('')}</div>
  </section>`;
}

/** Preenche as páginas 2 e 3 do carrossel (fora da tela até o usuário deslizar). */
function completarHeroi(ctx) {
  const pags = paginasHeroi(ctx);
  tela.querySelectorAll('.heroi-pag').forEach((el, i) => { if (i > 0) el.innerHTML = pags[i]; });
}

/** Posiciona o carrossel na última página vista e lembra a página ao deslizar. */
function ligarHeroi() {
  const box = tela.querySelector('.heroi-pags');
  if (!box) return;
  // a altura acompanha a página visível (as páginas têm alturas diferentes)
  const ajustarAltura = (i) => { const p = box.children[i]; if (p) box.style.height = p.offsetHeight + 'px'; };
  box.scrollLeft = lerPagina() * box.clientWidth;
  ajustarAltura(lerPagina());
  let t = null;
  box.onscroll = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      const i = Math.round(box.scrollLeft / box.clientWidth);
      ajustarAltura(i);
      tela.querySelectorAll('[data-ir-pag]').forEach((b) => b.setAttribute('aria-selected', Number(b.dataset.irPag) === i));
      try { localStorage.setItem('heroiPag', String(i)); } catch {}
    }, 90);
  };
}

async function mudarDia(chave) {
  estado.dataAtual = chave;
  await desenhar();
}

// v47: o que não aparece no 1º quadro (fotos, chips "Ontem/De sempre", pontos de aderência da semana, avisos de backup/dobras,
// páginas 2 e 3 do resumo) é lido e desenhado depois da pintura; a última leitura do mesmo dia é reaproveitada para não piscar.
let secundario = null, usado = null, gerDiario = 0, baseCache = null, customPorIdCache = null, eqMapaCache = null, pesoDiaCache = 0;
const aposPintar = (f) => requestAnimationFrame(() => setTimeout(f, 0));

function htmlNotas(bk, dias, ehHoje) {
  return `${bk.dias > 30 && ehHoje ? `<a class="nota" data-sec href="#config">${ic('save', 'p')} ${bk.nunca ? `Você usa o app há ${bk.dias} dias sem backup` : `Último backup há ${bk.dias} dias`} — tocar para exportar.</a>` : ''}
    ${dias > 30 && ehHoje ? `<a class="nota" data-sec href="#registros?aba=dobras">${ic('ruler', 'p')} Última avaliação de dobras há ${dias} dias — tocar para registrar.</a>` : ''}`;
}

function htmlRefeicoes(refs, diaSemItens) {
  return `${diaSemItens ? '' : `<div class="seg seg-modo" role="group" aria-label="Modo de visualização">
        <button type="button" data-modo="ref" aria-pressed="${modoVista() === 'ref'}">${ic('utensils', 'p')} Por refeição</button>
        <button type="button" data-modo="tempo" aria-pressed="${modoVista() === 'tempo'}">${ic('clock', 'p')} Linha do tempo</button></div>`}
      ${modoVista() === 'tempo' && !diaSemItens ? linhaDoTempoHtml(refs) : blocoRefeicoes(refs)}`;
}

function calcularChips(refs, ontem, recentes) {
  const out = {};
  const vazias = refs.filter((r) => !(dia.refeicoes[r.id] || []).length);
  if (vazias.length) {
    const anteriores = recentes.filter((d) => d.data < estado.dataAtual);
    for (const r of vazias) {
      const deOntem = ontem.refeicoes[r.id] || [];
      const sempre = refeicaoDeSempre(anteriores, r.id);
      const igual = sempre.length && sempre.length === deOntem.length && sempre.every((it) => deOntem.some((o) => o.foodId === it.foodId));
      out[r.id] = { ontem: deOntem.length, sempre: igual ? [] : sempre };
    }
  }
  return out;
}

async function desenhar() {
  const seqNav = tela?.dataset?.navSeq || '';
  const minha = ++gerDiario;
  desenharTopo();
  // só o necessário para o 1º quadro, numa leitura só
  const [diaLido, peso, ativos, agua, workouts, rascRotulo, rascMidias] = await Promise.all([
    lerDia(estado.dataAtual),
    pesoAtual(),
    datasComRegistro(),
    db.get('water', estado.dataAtual),
    db.getAll('workouts').catch(() => []),
    db.get('kv', CHAVE_RASCUNHO_ROTULO).catch(() => null),
    lerRascunhosMidia(db).catch(() => ({ itens: [] })),
  ]);
  if (seqNav && tela.dataset.navSeq !== seqNav) return;
  if (minha !== gerDiario) return;
  dia = diaLido;
  pesoDiaCache = peso || 0;
  treinouNoDia = diaTeveTreino(dia, estado.dataAtual, workouts);
  meta = metaDoDia(estado.metas, estado.dataAtual, peso, { treino: treinouNoDia });
  alvoProtRef = alvoProteinaRefeicao(peso);
  const ehHoje = estado.dataAtual === chaveData();
  const sec = secundario && secundario.data === estado.dataAtual && secundario.ehHoje === ehHoje
    ? secundario : { data: estado.dataAtual, ehHoje, sits: {}, fotos: {}, chips: {}, notas: '' };
  usado = sec;
  fotosCont = sec.fotos;
  chips = sec.chips;
  const tot = totalDia(dia);
  const restante = meta.kcal - tot.kcal;
  const frac = meta.kcal > 0 ? Math.min(tot.kcal / meta.kcal, 1) : 0;
  const C = 2 * Math.PI * 64;
  const refs = refeicoesDoDia(dia, estado.config.refeicoes);
  const diaSemItens = !Object.values(dia.refeicoes).some((l) => l.length);
  if (anelAntes && anelAntes.data !== estado.dataAtual) anelAntes = null;
  const ag = metaAguaAtual(estado.config, estado.perfil, peso, { treino: treinouNoDia, data: estado.dataAtual }), mlAgua = totalAgua(agua);
  const restMacros = { kcal: restante, prot: meta.prot - tot.prot, carb: meta.carb - tot.carb, gord: meta.gord - tot.gord };
  agoraRestante = restMacros;
  // itens novos desde o último desenho do mesmo dia entram deslizando
  const idsAgora = new Set(Object.values(dia.refeicoes).flat().map((i) => i.id));
  novos = idsAntes?.data === estado.dataAtual ? new Set([...idsAgora].filter((id) => !idsAntes.ids.has(id))) : new Set();
  idsAntes = { data: estado.dataAtual, ids: idsAgora };
  const ctxHeroi = { tot, restante, frac, C };
  tela.innerHTML = `
    ${faixaSemana(ativos, sec.sits)}
    <div class="diario-acoes" data-bloco="acoes">
      <a class="btn prim" href="#adicionar">${ic('plus', 'p')} Registrar alimento</a>
      <button type="button" class="btn suave" data-acoes aria-label="Mais ações rápidas">${ic('zap', 'p')} Ações</button>
    </div>
    ${ehHoje ? bannersRascunhosIAHtml(rascRotulo, rascMidias) : ''}
    ${ehHoje && !syncNovoDisponivel() && pendenteToque() ? '<button class="nota" data-drive>' + ic('cloud-upload', 'p') + ' Backup diário no Google Drive pendente — tocar para enviar.</button>' : ''}
    ${sec.notas}
    ${cartaoHeroi(ctxHeroi, true)}
    ${ehHoje && restante >= 50 ? `<section class="card agora-card" data-bloco="agora" aria-live="polite">${esqueleto(['', ''])}</section>` : ''}
    ${faixaEtiquetas()}
    ${blocoRecorrentes()}
    ${ehHoje ? '<section class="card checkin-card" data-bloco="checkin" hidden></section>' : ''}
    <section class="card agua-card" data-bloco="agua" aria-label="Água">
      <div class="gota">${ICONES.gota}</div>
      <div class="info"><b class="num">${fmtNum(mlAgua)} <span class="mudo">/ ${fmtNum(ag.metaMl)} ml</span></b>
        <div class="trilho"><div class="enche" style="width:${Math.min(100, (mlAgua / ag.metaMl) * 100)}%"></div></div>
        <a href="#registros?aba=agua" class="agua-meta-info">${esc(ag.explicacao)}</a></div>
      <button class="btn peq suave" data-agua aria-label="Adicionar 1 copo de ${ag.copoMl} ml">+ ${fmtNum(ag.copoMl)} ml</button>
    </section>
    ${ehHoje && estado.config.jejum?.ativo ? '<section class="card jejum-card" data-bloco="jejum" aria-live="polite"></section>' : ''}
    ${diaSemItens ? estadoVazio('prato', ehHoje ? 'Nada lançado hoje ainda' : 'Nada lançado neste dia', 'Toque no + de uma refeição (ou segure o + central) para lançar; deslize para os lados para trocar o dia.') : ''}
    <div data-bloco="refeicoes">${htmlRefeicoes(refs, diaSemItens)}</div>
    ${diaSemItens ? `<button class="btn bloco suave" data-bloco="copiar" data-copiar-dia>${ICONES.copiar} Copiar o dia anterior</button>` : ""}
    <a class="btn bloco suave" data-bloco="plano" href="#plano">${ic('calendar-days')} Planejar a semana</a>
    ${botaoOrganizar('diario')}`;
  aplicarLayout(tela, 'diario');
  ligarArrastarBlocos(tela, 'diario');
  animarAnel(anelAntes, { restante, frac, C });
  anelAntes = { restante, frac, data: estado.dataAtual };
  tela.onclick = clique;
  tela.onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('[data-detalhe], [data-painel-ref]')) e.target.click(); };
  ligarDeslizar();
  const vivo = () => minha === gerDiario && tela?.isConnected && !(seqNav && tela.dataset.navSeq !== seqNav);
  // depois da pintura: páginas 2–3 do resumo, carrossel, e as leituras que não aparecem no topo
  aposPintar(() => {
    if (!vivo()) return;
    completarHeroi(ctxHeroi);
    ligarHeroi();
    setTimeout(() => completarDiario(vivo, { ativos, peso, ehHoje, restMacros, workouts }), 0);
  });
  if (ehHoje) import('./checkin-ui.js').then((m) => { if (vivo()) m.cartaoCheckin(tela.querySelector('.checkin-card'), desenhar); }).catch(() => {});
  if (estado.config.tourVisto) setTimeout(() => (location.hash.slice(1) || 'diario').startsWith('diario') && talvezDica([
    { chave: 'heroi', el: tela.querySelector('.heroi-pontos'), texto: 'Deslize o resumo para ver macros, fibra, sódio e micronutrientes.' },
    { chave: 'mais', el: tela.querySelector('[data-acoes]'), texto: 'Toque em Ações para código de barras, foto do prato, voz, água e peso.' },
    { chave: 'apagar', el: tela.querySelector('.item'), texto: 'Deslize um item para a esquerda para apagar.' },
    { chave: 'painel', el: tela.querySelector('[data-painel-ref]'), texto: 'Toque no nome da refeição para ver o painel dela.' },
    { chave: 'trocar-dia', el: tela.querySelector('.semana'), texto: 'Deslize para os lados (fora dos itens) para trocar o dia.' },
  ]), 700);
}

/** 2ª etapa do desenho: lê o que não aparece no topo e atualiza só os pedaços afetados (sem refazer a tela). */
async function completarDiario(vivo, { ativos, peso, ehHoje, restMacros, workouts = [] }) {
  if (!vivo()) return;
  const data = estado.dataAtual;
  const [fotosLidas, dias, bk, ontem, recentes, sits, baseLida, eqLido, customRows] = await Promise.all([
    contagemDoDia(data).catch(() => ({})),
    estado.config.dobras?.lembrete !== false ? diasDesdeUltima().catch(() => null) : null,
    diasSemBackup().catch(() => ({ dias: 0 })),
    lerDia(somarDias(data, -1)),
    diariosRecentes(30).catch(() => []),
    situacoesSemana(somarDias(data, -diaSemana(data)), ativos, peso, workouts),
    baseCache ? Promise.resolve(baseCache) : carregarBase().catch(() => null),
    lerEquivalentesKv(db).catch(() => ({})),
    db.getAll('customFoods').catch(() => []),
  ]);
  const baseJaEstava = !!baseCache;
  const eqAntesStr = JSON.stringify(eqMapaCache || {});
  if (baseLida && !baseCache) baseCache = baseLida;
  customPorIdCache = new Map((customRows || []).map(([k, v]) => [k, v]).filter(([, v]) => v));
  eqMapaCache = eqLido;
  let novosEqAuto = 0;
  if (baseCache?.foods?.length) {
    const itensRecent = [dia, ...(recentes || [])].flatMap((d) => Object.values(d?.refeicoes || {}).flat());
    const customList = [...customPorIdCache.values()];
    const resAuto = await autoLigarEquivalentesFaltantes(baseCache, {
      itens: itensRecent,
      customFoods: customList,
    }).catch(() => ({ adicionados: 0, eqMapa: eqLido }));
    if (resAuto.adicionados > 0) {
      novosEqAuto = resAuto.adicionados;
      eqMapaCache = resAuto.eqMapa;
    } else if (resAuto.adiadoSync && typeof window !== 'undefined') {
      window.addEventListener('dieta-sync-inicial', () => {
        if (!baseCache?.foods?.length) return;
        autoLigarEquivalentesFaltantes(baseCache, { itens: itensRecent, customFoods: customList })
          .then((r) => {
            if (r.adicionados > 0 && vivo() && estado.dataAtual === data) {
              eqMapaCache = r.eqMapa;
              const totNow = totalDia(dia);
              const restNow = meta.kcal - totNow.kcal;
              const fracNow = meta.kcal > 0 ? Math.min(totNow.kcal / meta.kcal, 1) : 0;
              const p3 = tela.querySelector('.heroi-pag[data-pag="2"]');
              if (p3) p3.innerHTML = paginasHeroi({ tot: totNow, restante: restNow, frac: fracNow, C: 2 * Math.PI * 64 })[2];
            }
          }).catch(() => {});
      }, { once: true });
    }
  }
  const eqMudou = eqAntesStr !== JSON.stringify(eqMapaCache || {});
  if (!vivo() || estado.dataAtual !== data) return;
  if (ehHoje && estado.config.jejum?.ativo) desenharJejum(recentes);
  const refs = refeicoesDoDia(dia, estado.config.refeicoes);
  const novoChips = calcularChips(refs, ontem, recentes);
  const diariosSem = [dia, ...recentes.filter((d) => d.data !== data)];
  const plantasSem = plantasDaSemana(diariosSem, data, baseCache?.porId || new Map());
  const saldoSem = saldoSemanal(
    diariosSem,
    (dt, d) => metaDoDia(estado.metas, dt, peso, { treino: diaTeveTreino(d, dt, workouts) }),
    data,
    { hoje: chaveData() },
  );
  const novo = { data, ehHoje, sits, fotos: fotosLidas, chips: novoChips, notas: htmlNotas(bk, dias, ehHoje), plantasSem, saldoSem };
  const antes = usado;
  secundario = novo; usado = novo; fotosCont = novo.fotos; chips = novo.chips;
  const mudou = (k) => JSON.stringify(antes[k]) !== JSON.stringify(novo[k]);
  const molde = (html) => { const t = document.createElement('template'); t.innerHTML = html; return t.content; };
  if (mudou('saldoSem')) {
    const extEl = tela.querySelector('[data-resumo-extras]');
    if (extEl) extEl.replaceWith(molde(htmlResumoExtras(totalDia(dia))).firstElementChild);
  }
  if (mudou('plantasSem') || (!baseJaEstava && !!baseLida) || novosEqAuto > 0 || eqMudou) {
    const totNow = totalDia(dia);
    const restNow = meta.kcal - totNow.kcal;
    const fracNow = meta.kcal > 0 ? Math.min(totNow.kcal / meta.kcal, 1) : 0;
    const p3 = tela.querySelector('.heroi-pag[data-pag="2"]');
    if (p3) {
      const pags = paginasHeroi({ tot: totNow, restante: restNow, frac: fracNow, C: 2 * Math.PI * 64 });
      p3.innerHTML = pags[2];
    }
  }
  if (mudou('sits')) {
    const el = tela.querySelector('.semana');
    if (el) { const n = molde(faixaSemana(ativos, sits)).firstElementChild; n.hidden = el.hidden; el.replaceWith(n); }
  }
  if (mudou('notas')) {
    tela.querySelectorAll('[data-sec]').forEach((e) => e.remove());
    tela.querySelector('.heroi')?.before(molde(novo.notas));
  }
  if (mudou('fotos') || mudou('chips')) {
    const box = tela.querySelector('[data-bloco="refeicoes"]');
    if (box) {
      const guardaNovos = novos; novos = new Set();       // não repete a animação de entrada dos itens recém-lançados
      box.innerHTML = htmlRefeicoes(refs, !Object.values(dia.refeicoes).some((l) => l.length));
      novos = guardaNovos;
    }
  }
  if (ehHoje && restMacros.kcal >= 50) {
    const ocioso = window.requestIdleCallback || ((f) => setTimeout(f, 400));
    ocioso(() => { if (vivo() && tela.querySelector('.agora-card')) desenharAgora(restMacros); }, { timeout: 1500 });
  }
  if (ehHoje && estado.config.agua?.climaAuto !== false) {
    atualizarClimaHoje(estado.config.agua, { interativo: false }).then(async (climaNovo) => {
      if (!climaNovo || !vivo() || estado.dataAtual !== data) return;
      const card = tela.querySelector('.agua-card');
      if (!card) return;
      const agNovo = metaAguaAtual(estado.config, estado.perfil, peso, { treino: treinouNoDia, clima: climaNovo, data });
      const aguaAtual = await db.get('water', data).catch(() => null);
      const mlAgora = totalAgua(aguaAtual);
      if (!vivo() || !card.isConnected) return;
      const bEl = card.querySelector('.info b');
      const encheEl = card.querySelector('.enche');
      const expEl = card.querySelector('.agua-meta-info');
      if (bEl) bEl.innerHTML = `${fmtNum(mlAgora)} <span class="mudo">/ ${fmtNum(agNovo.metaMl)} ml</span>`;
      if (encheEl) encheEl.style.width = `${Math.min(100, (mlAgora / Math.max(1, agNovo.metaMl)) * 100)}%`;
      if (expEl) expEl.textContent = agNovo.explicacao;
    }).catch(() => {});
  }
}

// ---------- Jejum intermitente (opcional, Ajustes › Atalhos, rotinas e jejum) ----------

let relogioJejum = null;
async function desenharJejum(recentesPre = null) {
  const el = tela.querySelector('.jejum-card');
  if (!el) return;
  const { jejumAtual, historicoJejum, fmtDuracao } = await import('../jejum.js');
  const diarios = Array.isArray(recentesPre) ? recentesPre.slice(0, 10) : await diariosRecentes(10);
  const meta = estado.config.jejum?.meta || 16;
  const hist = historicoJejum(diarios, 7);
  const pintar = () => {
    if (!el.isConnected) { clearInterval(relogioJejum); return; }
    const j = jejumAtual(diarios);
    if (!j) { el.innerHTML = `<h2>${ic('hourglass')} Jejum</h2><p class="mudo" style="margin:4px 0 0">Começa a contar a partir do próximo lançamento (os itens novos guardam o horário).</p>`; return; }
    const frac = Math.min(1, j.horas / meta), fim = new Date(j.desde + meta * 3600000);
    el.innerHTML = `<div class="card-tit"><h2>${ic('hourglass')} Jejum</h2><span class="mudo num">meta ${meta} h</span></div>
      <p class="jejum-tempo num"><b>${fmtDuracao(j.horas)}</b> <span class="mudo">${j.horas >= meta ? 'meta cumprida' : `até ${String(fim.getHours()).padStart(2, '0')}:${String(fim.getMinutes()).padStart(2, '0')}`}</span></p>
      <div class="trilho-m"><i style="width:${frac * 100}%;background:var(--acento)"></i></div>
      ${hist.length ? `<p class="mudo num jejum-hist">Últimas noites: ${hist.map((h) => `<span class="${h.horas >= meta ? 'ok' : ''}">${Math.round(h.horas * 10) / 10} h</span>`).join(' · ')}
        (${hist.filter((h) => h.horas >= meta).length} de ${hist.length} na meta)</p>` : ''}`;
  };
  pintar();
  clearInterval(relogioJejum);
  if (!el.isConnected) return;
  relogioJejum = setInterval(pintar, 60000);
}

// ---------- "O que comer agora": primeira sugestão já visível ----------

let comboAgora = null;
let carregandoAgoraIA = false;
async function desenharAgora(restMacros) {
  const el = tela.querySelector('.agora-card');
  const s = await primeiraSugestao(dia, restMacros).catch(() => null);
  if (!el?.isConnected) return;
  comboAgora = s;
  const cab = `<div class="card-tit"><h2>${ic('utensils')} O que comer agora</h2><span class="mudo num">faltam ${fmtKcal(restMacros.kcal)} kcal</span></div>`;
  if (!s) {
    el.innerHTML = `${cab}<div class="agora-acoes"><button type="button" class="btn prim" data-agora-ia ${carregandoAgoraIA ? 'disabled' : ''}>${ic('sparkles', 'p')} ${carregandoAgoraIA ? 'Consultando Nutri IA…' : 'Pedir à Nutri IA'}</button><button type="button" class="btn suave" data-agora>Ver opções</button></div>`;
    return;
  }
  const curto = (n) => String(n || '').split(',')[0].trim();
  const ehIA = s.origem === 'ia' && s.opcaoIA;
  const titulo = ehIA ? s.opcaoIA.titulo : (s.combo.titulo || 'Combinação equilibrada');
  const itens = ehIA ? s.opcaoIA.itens : s.combo.itens;
  const tot = ehIA ? s.tot : s.combo.tot;
  const selo = ehIA
    ? `${ic('sparkles', 'p')} Nutri IA · ${s.opcaoIA.soDespensa ? 'Em casa' : 'Com extras'}`
    : `${ic('leaf', 'p')} ${s.combo.usaDespensa ? 'Em casa' : s.combo.usaHabitos ? 'Seu hábito' : 'Equilibrado'}`;
  el.innerHTML = `${cab}
    <div class="agora-head-sug">
      <b class="agora-tit">${esc(titulo)}</b>
      <span class="chip">${selo}</span>
    </div>
    <ul class="agora-lista">${itens.map((it) => `<li><span>${esc(curto(it.food ? it.food.nome : it.nome))}</span><b class="num">${fmtG(it.g)} g</b></li>`).join('')}</ul>
    ${ehIA && s.opcaoIA.preparo ? `<p class="agora-prep mudo">${esc(s.opcaoIA.preparo)}</p>` : ''}
    <p class="agora-macros num mudo">${esc(s.nomeRef)}: <b>${fmtKcal(tot.kcal)} kcal</b> · P ${fmtG(tot.prot)} · C ${fmtG(tot.carb)} · G ${fmtG(tot.gord)} g</p>
    <div class="agora-acoes">
      <button type="button" class="btn prim" data-agora-lancar>Lançar no ${esc(s.nomeRef.toLowerCase())}</button>
      <button type="button" class="btn suave" data-agora-ia ${carregandoAgoraIA ? 'disabled' : ''} aria-label="Sugestão da Nutricionista IA">${ic('sparkles', 'p')} ${carregandoAgoraIA ? '…' : 'Nutri IA'}</button>
      <button type="button" class="btn texto" data-agora>Mais</button>
    </div>`;
}

// ---------- Refeições: por refeição (compactas) ou linha do tempo ----------

const modoVista = () => { try { return localStorage.getItem('diarioModo') === 'tempo' ? 'tempo' : 'ref'; } catch { return 'ref'; } };
const recolhidas = () => { try { return new Set(JSON.parse(localStorage.getItem('refsRecolhidas') || '[]')); } catch { return new Set(); } };

/** Refeições com itens viram cartões; vazias seguidas se juntam num cartão de linhas. */
function blocoRefeicoes(refs) {
  const partes = [];
  let vaz = [];
  const fecharVazias = () => { if (vaz.length) partes.push(`<section class="card refs-vazias">${vaz.join('')}</section>`); vaz = []; };
  for (const r of refs) {
    if ((dia.refeicoes[r.id] || []).length) { fecharVazias(); partes.push(cartaoRefeicao(r)); }
    else vaz.push(linhaVazia(r));
  }
  fecharVazias();
  return partes.join('');
}

function linhaVazia(r) {
  const c = chips[r.id], dois = c && c.ontem && c.sempre.length;   // dois chips não cabem na linha: vão para baixo do nome
  return `<div class="ref-vazia${dois ? ' duas' : ''}" data-ref="${r.id}">
    <button type="button" class="rv-nome" data-menu aria-label="${esc(r.nome)}: mais opções"><span class="ref-ico" aria-hidden="true">${iconeRef(r.id)}</span><span>${esc(r.nome)}</span></button>
    <div class="rv-chips">${chipsRefeicao(r)}</div>
    <button type="button" class="ico rv-add" data-add aria-label="Adicionar em ${esc(r.nome)}">${ic('plus')}</button></div>`;
}

function linhaItem(it, refId, extra = '') {
  return `<li class="item-wrap${novos.has(it.id) ? ' novo' : ''}${it.planejado ? ' planejado' : ''}" data-ref="${refId}"><div class="fundo-apagar" aria-hidden="true">Apagar</div>
    <div class="item" data-item="${it.id}">${extra}
    <div class="info" data-editar><div class="nome">${esc(it.nome)}</div>
      <div class="mudo num">${it.planejado ? 'Planejado · ' : ''}${it.rapido ? `Adição rápida · P ${fmtG(it.n.prot)} C ${fmtG(it.n.carb)} G ${fmtG(it.n.gord)}`
        : `${rotuloQtdItem(it)}${it.falta?.length ? ' · dados parciais' : ''}`}</div></div>
    <span class="kcal num">${fmtKcal(it.n.kcal)}</span>
    ${it.planejado ? `<button class="ico confirmar" data-confirmar aria-label="Comi: confirmar ${esc(it.nome)}">${ic('circle-check', 'g')}</button>`
      : `<button class="ico" data-apagar aria-label="Apagar ${esc(it.nome)}">${ICONES.lixo}</button>`}</div></li>`;
}

const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** Itens por horário de lançamento (itens antigos ou copiados ficam no horário padrão da refeição). */
function linhaDoTempoHtml(refs) {
  const nomes = Object.fromEntries(refs.map((r) => [r.id, r.nome]));
  let antes = '';
  return `<section class="card tempo"><ul class="itens">${linhaDoTempo(dia, refs).map(({ refId, item, min }) => {
    const chave = refId + hhmm(min), cab = chave !== antes;
    antes = chave;
    return (cab ? `<li class="tempo-h"><span class="num">${hhmm(min)}</span><span class="ref-ico" aria-hidden="true">${iconeRef(refId)}</span>${esc(nomes[refId] || '')}</li>` : '')
      + linhaItem(item, refId);
  }).join('')}</ul></section>`;
}

/** Deslizar item para a esquerda apaga (com desfazer); deslizar fora dos itens troca o dia. */
let desligarDeslizar = null;

function ligarDeslizar() {
  desligarDeslizar?.();
  let alvo = null, x0 = 0, y0 = 0, dx = 0, horizontal = null, trocaDia = false;
  let timerMover = null, movendo = null, fantasma = null, destinoAtual = null, pointerIdAtivo = null;
  const raizTela = tela;
  raizTela.style.touchAction = 'pan-y';                     // gesto horizontal fica com o app; rolagem vertical normal

  const bloquearScrollTouch = (ev) => {
    if (movendo && ev.cancelable) ev.preventDefault();
  };
  const bloquearContexto = (ev) => {
    if (timerMover || movendo) ev.preventDefault();
  };

  const limparMover = () => {
    clearTimeout(timerMover); timerMover = null;
    if (fantasma) { fantasma.remove(); fantasma = null; }
    document.querySelectorAll('.item-ghost').forEach((g) => g.remove());
    raizTela.querySelectorAll('.drop-alvo, .drop-hover').forEach((el) => el.classList.remove('drop-alvo', 'drop-hover'));
    raizTela.querySelectorAll('.item-origem-mover').forEach((el) => el.classList.remove('item-origem-mover'));
    raizTela.classList.remove('movendo-item');
    if (pointerIdAtivo != null) {
      try { raizTela.releasePointerCapture(pointerIdAtivo); } catch {}
    }
    movendo = null; destinoAtual = null; pointerIdAtivo = null;
    window.removeEventListener('touchmove', bloquearScrollTouch, { passive: false });
    window.removeEventListener('blur', cancelarTudo);
  };

  const cancelarTudo = () => {
    limparMover();
    if (alvo && alvo !== raizTela) { alvo.classList.remove('arrastando'); alvo.style.transform = ''; }
    else if (alvo === raizTela) raizTela.style.transform = '';
    alvo = null; horizontal = null; trocaDia = false; dx = 0;
  };

  const acharDestinoRef = (cx, cy) => {
    const zonas = [...raizTela.querySelectorAll('section.ref[data-ref], .ref-vazia[data-ref]')];
    for (const z of zonas) {
      if (z.dataset.ref === movendo?.origRef) continue;
      const r = z.getBoundingClientRect();
      if (cx >= r.left - 8 && cx <= r.right + 8 && cy >= r.top - 6 && cy <= r.bottom + 6) return z;
    }
    return null;
  };

  raizTela.oncontextmenu = bloquearContexto;
  raizTela.onlostpointercapture = () => { if (movendo) limparMover(); };

  raizTela.onpointerdown = (e) => {
    if (e.button && e.button !== 0) return;
    if (pointerIdAtivo != null && pointerIdAtivo !== e.pointerId) return;
    horizontal = null; dx = 0;
    const li = e.target.closest('.item');
    if (li && modoVista() === 'ref' && !e.target.closest('[data-apagar], [data-confirmar]')) {
      const wrap = li.closest('.item-wrap[data-ref]');
      const origRef = wrap?.dataset.ref;
      const itemId = li.dataset.item;
      if (origRef && itemId) {
        const px = e.clientX, py = e.clientY, pid = e.pointerId;
        pointerIdAtivo = pid;
        clearTimeout(timerMover);
        timerMover = setTimeout(() => {
          if (!li.isConnected || !raizTela.isConnected || raizTela.classList.contains('arrastar-ativo') || horizontal) return;
          alvo = null;
          movendo = { origRef, itemId, li, nome: li.querySelector('.nome')?.textContent || 'Item', kcal: li.querySelector('.kcal')?.textContent || '' };
          vibrar(18);
          raizTela.classList.add('movendo-item');
          li.classList.add('item-origem-mover');
          raizTela.querySelectorAll('section.ref[data-ref], .ref-vazia[data-ref]').forEach((z) => {
            if (z.dataset.ref !== origRef) z.classList.add('drop-alvo');
          });
          fantasma = document.createElement('div');
          fantasma.className = 'item-ghost';
          fantasma.innerHTML = `<span>${esc(movendo.nome)}</span><b class="num">${esc(movendo.kcal)} kcal</b>`;
          fantasma.style.left = `${px}px`;
          fantasma.style.top = `${py}px`;
          document.body.appendChild(fantasma);
          window.addEventListener('touchmove', bloquearScrollTouch, { passive: false });
          window.addEventListener('blur', cancelarTudo);
          try { raizTela.setPointerCapture(pid); } catch {}
        }, 380);
      }
    }
    if (e.pointerType === 'mouse') { x0 = e.clientX; y0 = e.clientY; return; }
    if (!li && e.target.closest('input, select, textarea, .semana, .heroi-pags, .rv-chips, .seg')) return;
    alvo = li || raizTela; trocaDia = !li; x0 = e.clientX; y0 = e.clientY; pointerIdAtivo = e.pointerId;
  };
  raizTela.onpointermove = (e) => {
    if (pointerIdAtivo != null && e.pointerId !== pointerIdAtivo) return;
    if (movendo) {
      if (fantasma) { fantasma.style.left = `${e.clientX}px`; fantasma.style.top = `${e.clientY}px`; }
      const z = acharDestinoRef(e.clientX, e.clientY);
      if (z !== destinoAtual) {
        destinoAtual?.classList.remove('drop-hover');
        destinoAtual = z;
        destinoAtual?.classList.add('drop-hover');
      }
      if (e.clientY < 80) window.scrollBy(0, -10);
      else if (e.clientY > window.innerHeight - 90) window.scrollBy(0, 10);
      return;
    }
    const mx = e.clientX - x0, my = e.clientY - y0;
    if (timerMover && Math.hypot(mx, my) > 10) { clearTimeout(timerMover); timerMover = null; }
    if (!alvo || raizTela.classList.contains('arrastar-ativo')) return;
    if (horizontal == null && Math.abs(mx) + Math.abs(my) > 8) horizontal = Math.abs(mx) > Math.abs(my) * 1.3;
    if (!horizontal) return;
    if (trocaDia) { dx = mx; raizTela.style.transform = `translateX(${mx * 0.25}px)`; return; }
    dx = Math.min(0, mx);
    alvo.classList.add('arrastando');
    alvo.style.transform = `translateX(${dx}px)`;
  };
  const soltar = async (e) => {
    if (e && pointerIdAtivo != null && e.pointerId !== pointerIdAtivo) return;
    clearTimeout(timerMover); timerMover = null;
    if (movendo) {
      const m = movendo;
      const destEl = destinoAtual || (e ? acharDestinoRef(e.clientX, e.clientY) : null);
      const destRef = destEl?.dataset.ref;
      limparMover();
      horizontal = null;
      ignorarClique = true; setTimeout(() => { ignorarClique = false; }, 450);
      if (destRef && destRef !== m.origRef) {
        const refsAtuais = refeicoesDoDia(dia, estado.config.refeicoes);
        const nomeDest = refsAtuais.find((r) => r.id === destRef)?.nome || 'Refeição';
        const nomeOrig = refsAtuais.find((r) => r.id === m.origRef)?.nome || 'Refeição';
        const atual = await lerDia(estado.dataAtual);
        const { dia: d, movido } = moverItem(atual, m.origRef, destRef, nomeDest, m.itemId);
        if (movido) {
          await gravarDia(d);
          vibrar(12);
          await desenhar();
          aviso(`${movido.nome} → ${nomeDest}`, {
            acao: async () => {
              const cur = await lerDia(estado.dataAtual);
              const { dia: dVolta } = moverItem(cur, destRef, m.origRef, nomeOrig, movido.id);
              await gravarDia(dVolta);
              desenhar();
            },
          });
        }
      }
      return;
    }
    pointerIdAtivo = null;
    if (!alvo) { horizontal = null; return; }
    if (trocaDia) {
      alvo = null; raizTela.style.transform = '';
      const eraH = horizontal; horizontal = null;
      if (eraH && Math.abs(dx) > 70) {
        ignorarClique = true; setTimeout(() => { ignorarClique = false; }, 400);
        vibrar(8);
        const passo = dx < 0 ? 1 : -1;
        raizTela.classList.remove('dia-esq', 'dia-dir'); void raizTela.offsetWidth;
        raizTela.classList.add(passo > 0 ? 'dia-esq' : 'dia-dir');
        mudarDia(somarDias(estado.dataAtual, passo));
      }
      return;
    }
    const li = alvo; alvo = null;
    const eraH = horizontal; horizontal = null;
    li.classList.remove('arrastando');
    if (eraH && dx < -8) {                        // o "click" que segue o arraste não abre a edição
      ignorarClique = true;
      setTimeout(() => { ignorarClique = false; }, 400);
    }
    if (dx < -110) {
      li.style.transform = 'translateX(-100%)';
      vibrar(15);
      const refId = li.closest('[data-ref]').dataset.ref;
      setTimeout(() => apagar(refId, li.dataset.item), 160);
    } else li.style.transform = '';
  };
  raizTela.onpointerup = soltar;
  raizTela.onpointercancel = cancelarTudo;

  const antDesl = raizTela._desligarArrastar;
  desligarDeslizar = () => {
    cancelarTudo();
    raizTela.onlostpointercapture = null;
  };
  raizTela._desligarArrastar = () => {
    desligarDeslizar?.();
    antDesl?.();
  };
}

/** Refeição com itens: cabeçalho (nome, kcal que recolhe/expande, +, ⋯), mini-barra P/C/G e itens. */
function cartaoRefeicao(r) {
  const itens = dia.refeicoes[r.id] || [];
  const t = totalRefeicao(dia, r.id);
  const nf = fotosCont[r.id] || 0;
  const rec = recolhidas().has(r.id);
  const kM = { p: t.prot * 4, c: t.carb * 4, g: t.gord * 9 }, kS = kM.p + kM.c + kM.g || 1;
  const protOk = alvoProtRef && t.prot >= alvoProtRef;
  return `<section class="card ref${rec ? ' recolhida' : ''}" data-ref="${r.id}">
    <div class="ref-tit"><h2 data-painel-ref role="button" tabindex="0" aria-label="Painel de ${esc(r.nome)}"><span class="ref-ico" aria-hidden="true">${iconeRef(r.id)}</span><span>${esc(r.nome)}</span></h2>
      <button type="button" class="ref-kcal num" data-recolher aria-expanded="${!rec}" aria-label="${fmtKcal(t.kcal)} kcal. ${rec ? 'Mostrar' : 'Esconder'} itens">
        <b>${fmtKcal(t.kcal)}</b><span class="mudo">kcal</span>${ic('chevron-down', 'p')}</button>
      <button type="button" class="ico" data-add aria-label="Adicionar em ${esc(r.nome)}">${ic('plus')}</button>
      <button type="button" class="ico" data-menu aria-label="Mais opções de ${esc(r.nome)}">${ICONES.pontos}</button></div>
    <div class="ref-mini">
      <div class="pilha" aria-hidden="true"><i style="width:${(kM.p / kS) * 100}%;background:var(--prot)"></i><i style="width:${(kM.c / kS) * 100}%;background:var(--carb)"></i><i style="width:${(kM.g / kS) * 100}%;background:var(--gord)"></i></div>
      <span class="num mudo"><span class="${protOk ? 'prot-ok' : ''}" title="Alvo por refeição: ${alvoProtRef} g (0,4 g/kg)">P ${fmtG(t.prot)}${protOk ? ic('check', 'p') : ''}</span> · C ${fmtG(t.carb)} · G ${fmtG(t.gord)} g</span>
      ${nf ? `<button type="button" class="chip-tog" data-fotos aria-label="${nf} foto(s) da refeição">${ic('camera', 'p')} ${nf}</button>` : ''}</div>
    <div class="ref-corpo"><div class="ref-corpo-in"><ul class="itens">${itens.map((it) => linhaItem(it, r.id)).join('')}</ul></div></div>
  </section>`;
}

/** Anima o número do anel e o arco do valor anterior até o atual (sem animação se o sistema pede menos movimento). */
function animarAnel(antes, { restante, frac, C }) {
  const num = tela.querySelector('[data-anel-num]'), arco = tela.querySelector('.anel .valor');
  if (!num || !arco) return;
  const fim = () => { num.textContent = fmtKcal(Math.abs(restante)); arco.setAttribute('stroke-dashoffset', C * (1 - frac)); };
  if (!antes || document.visibilityState !== 'visible' || matchMedia('(prefers-reduced-motion: reduce)').matches
    || (antes.restante === restante && antes.frac === frac)) return fim();
  setTimeout(() => { if (num.isConnected) fim(); }, 650);   // garante o valor final mesmo se a animação for interrompida
  arco.style.transition = 'stroke-dashoffset .5s ease-out';
  requestAnimationFrame(() => arco.setAttribute('stroke-dashoffset', C * (1 - frac)));
  const t0 = performance.now(), de = antes.restante, dur = 500;
  const passo = (t) => {
    const k = Math.min(1, (t - t0) / dur), e = 1 - (1 - k) ** 3;
    num.textContent = fmtKcal(Math.abs(de + (restante - de) * e));
    if (k < 1 && num.isConnected) requestAnimationFrame(passo); else fim();
  };
  requestAnimationFrame(passo);
}

/** Chips de 1 toque (só em refeição vazia). */
function chipsRefeicao(r) {
  const c = chips[r.id];
  if (!c || (!c.ontem && !c.sempre.length)) return '';
  return `${c.ontem ? `<button type="button" class="chip-tog" data-chip-ontem aria-label="Repetir ${esc(r.nome.toLowerCase())} de ontem (${c.ontem} itens)">${ic('rotate-ccw', 'p')} Ontem</button>` : ''}${
    c.sempre.length ? `<button type="button" class="chip-tog" data-chip-sempre aria-label="Seu ${esc(r.nome.toLowerCase())} de sempre (${c.sempre.length} itens)">${ic('star', 'p')} De sempre</button>` : ''}`;
}

/** "38 g", "200 mL" ou "2 × fatia · 50 g" (gramas sem casas decimais só na exibição). */
function rotuloQtdItem(it) {
  if (it.porcao?.ml) return `${fmtG(it.porcao.qtd)} mL`;
  return `${it.porcao && it.porcao.nome !== 'grama' ? `${fmtNum(it.porcao.qtd)} × ${esc(it.porcao.nome)} · ` : ''}${fmtG(it.g)} g`;
}

async function clique(e) {
  if (ignorarClique) { ignorarClique = false; return; }
  const ir = e.target.closest('[data-ir]');
  if (ir) return mudarDia(ir.dataset.ir);
  if (e.target.closest('[data-agua]')) return adicionarAgua();
  if (e.target.closest('[data-continuar-rotulo]')) return folhaRotulo({ continuar: true, aoSalvar: () => desenhar() });
  if (e.target.closest('[data-descartar-rotulo]')) {
    if (!(await confirmar('Descartar todas as fotos e campos deste rascunho de rótulo?', { titulo: 'Descartar rascunho', ok: 'Descartar', perigo: true }))) return;
    await limparRascunhoRotulo(db).catch(() => {});
    aviso('Rascunho descartado');
    return desenhar();
  }
  const contMid = e.target.closest('[data-continuar-midia]');
  if (contMid) return retomarRascunhoMidia(contMid.dataset.continuarMidia, { aoLancar: () => desenhar(), aoDescartar: () => desenhar() });
  const descMid = e.target.closest('[data-descartar-midia]');
  if (descMid) {
    if (!(await confirmar('Descartar as fotos salvas deste rascunho?', { titulo: 'Descartar rascunho', ok: 'Descartar', perigo: true }))) return;
    await removerRascunhoMidia(db, descMid.dataset.descartarMidia).catch(() => {});
    aviso('Rascunho descartado');
    return desenhar();
  }
  if (e.target.closest('[data-acoes]')) { const m = await import('./acoes.js'); return m.folhaAcoes(); }
  const pg = e.target.closest('[data-ir-pag]');
  if (pg) { const box = tela.querySelector('.heroi-pags'); return box.scrollTo({ left: Number(pg.dataset.irPag) * box.clientWidth, behavior: 'smooth' }); }
  const modo = e.target.closest('[data-modo]');
  if (modo) { try { localStorage.setItem('diarioModo', modo.dataset.modo); } catch {} return desenhar(); }
  const rec = e.target.closest('[data-recolher]');
  if (rec) {
    const sec = rec.closest('[data-ref]'), s = recolhidas(), fechar = !sec.classList.contains('recolhida');
    sec.classList.toggle('recolhida', fechar);
    rec.setAttribute('aria-expanded', !fechar);
    if (fechar) s.add(sec.dataset.ref); else s.delete(sec.dataset.ref);
    try { localStorage.setItem('refsRecolhidas', JSON.stringify([...s])); } catch {}
    return;
  }
  if (e.target.closest('[data-agora-lancar]') && comboAgora) {
    return comboAgora.origem === 'ia' && comboAgora.opcaoIA
      ? lancarOpcaoIA(estado.dataAtual, comboAgora.refId, comboAgora.opcaoIA, desenhar)
      : lancarCombo(estado.dataAtual, comboAgora.refId, comboAgora.combo, desenhar);
  }
  if (e.target.closest('[data-agora-ia]')) {
    if (carregandoAgoraIA) return;
    const refIdAlvo = comboAgora?.refId || refeicaoPeloHorario();
    carregandoAgoraIA = true;
    desenharAgora(agoraRestante);
    try {
      const ops = await consultarComerAgoraIA({ dia, restante: agoraRestante, refId: refIdAlvo });
      if (!ops?.length) aviso('A Nutri IA não retornou receitas agora.');
    } catch (err) {
      aviso(err?.message || 'Não foi possível consultar a Nutri IA agora.');
    } finally {
      carregandoAgoraIA = false;
      desenharAgora(agoraRestante);
    }
    return;
  }
  if (e.target.closest('[data-detalhe]')) return abrirDetalhe();
  if (e.target.closest('[data-nota]')) return folhaNota();
  if (e.target.closest('[data-toggle-plantao]')) return alternarPlantao();
  if (e.target.closest('[data-prontidao]')) return folhaProntidao();
  if (e.target.closest('[data-gerenciar-rec]')) return folhaGerenciarRecorrentes(desenhar);
  if (e.target.closest('[data-lancar-todos-rec]')) return lancarTodosRecorrentes();
  const bRec = e.target.closest('[data-lancar-rec]');
  if (bRec) return lancarRecorrenteUnico(bRec.dataset.lancarRec);
  const dr = e.target.closest('[data-drive]');
  if (dr) { dr.disabled = true; try { await enviarAgora(); dr.remove(); } catch (err) { aviso(err.message, { ms: 8000 }); dr.disabled = false; } return; }
  if (e.target.closest('[data-copiar-dia]')) return copiarDeOntem(null);
  if (e.target.closest('[data-agora]')) return folhaOQueComer({ dia, restante: agoraRestante, aoLancar: desenhar });
  const sec = e.target.closest('[data-ref]');
  if (!sec) return;
  const refId = sec.dataset.ref;
  const nomeRef = refeicoesDoDia(dia, estado.config.refeicoes).find((r) => r.id === refId)?.nome;
  if (e.target.closest('[data-add]')) {
    estado.refeicaoAlvo = refId;
    estado.refeicaoDoDiario = true;
    location.hash = '#adicionar';
    return;
  }
  if (e.target.closest('[data-chip-ontem]')) { vibrar(10); return copiarDeOntem(refId); }
  if (e.target.closest('[data-chip-sempre]')) {
    const itens = chips[refId]?.sempre || [];
    const antes = dia;
    const depois = lancarSalva(dia, refId, nomeRef, { itens });
    await gravarDia(depois);
    const sodioAl = verificarSodioAlto(antes, depois, { adicionados: itens });
    vibrar(10);
    await desenhar();
    return aviso(`${itens.length} item(ns) → ${nomeRef}`, {
      sub: mensagemAlertaSodio(sodioAl),
      ms: sodioAl ? 5000 : 3000,
      acao: async () => { await gravarDia(antes); desenhar(); },
    });
  }
  if (e.target.closest('[data-painel-ref]')) return painelRefeicao(dia, meta, refId, { aoMudar: desenhar });
  if (e.target.closest('[data-fotos]')) return folhaFotos(estado.dataAtual, refId, nomeRef, desenhar);
  if (e.target.closest('[data-scan]')) return lerCodigoPara(refId);
  if (e.target.closest('[data-menu]')) return menuRefeicao(refId, nomeRef);
  const li = e.target.closest('[data-item]');
  if (!li) return;
  const item = dia.refeicoes[refId].find((i) => i.id === li.dataset.item);
  if (e.target.closest('[data-apagar]')) return apagar(refId, item.id);
  if (e.target.closest('[data-confirmar]')) {
    const antes = dia;
    const depois = confirmarPlanejado(dia, refId, item.id);
    await gravarDia(depois);
    const sodioAl = verificarSodioAlto(antes, depois, { adicionados: [item] });
    vibrar(12);
    await desenhar();
    return aviso(`${item.nome}: comido`, {
      sub: mensagemAlertaSodio(sodioAl),
      ms: sodioAl ? 5000 : 3000,
      acao: async () => { await gravarDia(antes); desenhar(); },
    });
  }
  if (e.target.closest('[data-editar]') && item.rapido) return folhaRapida(item, refId);
  if (e.target.closest('[data-editar]')) {
    folhaQuantidade({ ...item.por100, id: item.foodId, nome: item.nome, fonte: item.fonte }, {
      titulo: 'Editar item', g: item.g, porcao: item.porcao, refId, botao: 'Salvar', semAcoes: true,
      descontar: item.planejado ? null : item.n, planejado: !!item.planejado,
      aoApagar: () => apagar(refId, item.id),
      aoConfirmar: async ({ g, porcao, refId: novaRef, planejado }) => {
        const novo = alterarQuantidade(item, g, porcao);
        if (planejado) novo.planejado = true; else delete novo.planejado;
        const atual = await lerDia(estado.dataAtual);
        const nomeDest = estado.config.refeicoes.find((r) => r.id === novaRef)?.nome;
        const d = novaRef !== refId
          ? moverItem(atual, refId, novaRef, nomeDest, item.id, novo).dia
          : substituirItem(atual, refId, novo);
        await gravarDia(d);
        desenhar();
      },
    });
  }
}

/** Código de barras → quantidade → lança na refeição. */
function lerCodigoPara(refId) {
  return abrirScanner({
    aoAlimento: (food) => folhaQuantidade(food, {
      refId,
      aoConfirmar: async ({ g, porcao, refId: r, planejado }) => {
        const ref = estado.config.refeicoes.find((x) => x.id === r);
        const antes = dia;
        const novo = criarItem(food, g, porcao);
        if (planejado) novo.planejado = true;
        const depois = adicionarItem(dia, r, ref.nome, novo);
        await gravarDia(depois);
        const sodioAl = verificarSodioAlto(antes, depois, { adicionados: [novo] });
        registrarRecente(food.id);
        await desenhar();
        aviso(`${food.nome} → ${ref.nome}`, {
          sub: mensagemAlertaSodio(sodioAl),
          ms: sodioAl ? 5000 : 3000,
          acao: async () => { await gravarDia(antes); desenhar(); },
        });
      },
    }),
  });
}

/** Menu ⋯ da refeição (também o toque no nome de uma refeição vazia). */
function menuRefeicao(refId, nomeRef) {
  const tem = (dia.refeicoes[refId] || []).length;
  const p = abrirFolha(nomeRef, `<div class="menu-lista">
    <button class="btn" data-op="painel">${ic('chart-pie')} Painel da refeição</button>
    <button class="btn" data-op="rapida">${ICONES.raio} Adição rápida (kcal e macros)</button>
    <button class="btn" data-op="scan">${ICONES.codigo} Ler código de barras</button>
    <button class="btn" data-op="ia">${ICONES.camera} Estimar por foto (IA)</button>
    <button class="btn" data-op="texto">${ic('mic')} Falar ou escrever o que comeu</button>
    <button class="btn" data-op="cardapio">${ic('clipboard-list')} Foto de cardápio (IA)</button>
    <button class="btn" data-op="salvas">${ic('star')} Lançar refeição salva</button>
    ${tem ? '<button class="btn" data-op="salvar">' + ic('save') + ' Salvar como refeição salva</button>' : ''}
    ${tem ? '<button class="btn" data-op="recorrente">' + ic('rotate-ccw') + ' Tornar item recorrente (1 toque)</button>' : ''}
    <button class="btn" data-op="copiar">${ICONES.copiar} Copiar ${esc(nomeRef)} de ontem</button>
    ${tem ? `<button class="btn" data-op="copiar-dias">${ic('calendar-range')} Copiar ${esc(nomeRef)} para outros dias</button>` : ''}
    ${Object.values(dia.refeicoes).some((l) => l.length) ? `<button class="btn" data-op="copiar-dia">${ic('calendar-range')} Copiar o dia inteiro para outros dias</button>` : ''}
    <button class="btn" data-op="fotos">${ICONES.camera} Foto da refeição ${fotosCont[refId] ? `(${fotosCont[refId]})` : ''}</button></div>`);
  const depois = (f) => { fecharFolha(); setTimeout(f, 350); };
  p.onclick = (ev) => {
    const op = ev.target.closest('[data-op]')?.dataset.op;
    if (op === 'painel') depois(() => painelRefeicao(dia, meta, refId, { aoMudar: desenhar }));
    if (op === 'rapida') folhaRapida(null, refId);
    if (op === 'ia') depois(() => folhaFotoIA({ data: estado.dataAtual, refId, aoLancar: desenhar }));
    if (op === 'texto') depois(() => import('./frase-ui.js').then((m) => m.folhaFrase({ data: estado.dataAtual, refId, aoLancar: desenhar })));
    if (op === 'cardapio') depois(() => folhaCardapioIA({ data: estado.dataAtual, refId, aoLancar: desenhar }));
    if (op === 'salvas') depois(() => folhaSalvas({ data: estado.dataAtual, refId, aoLancar: desenhar }));
    if (op === 'salvar') depois(() => folhaSalvarRefeicao(dia.refeicoes[refId], nomeRef));
    if (op === 'recorrente') depois(() => {
      const lista = dia.refeicoes[refId] || [];
      if (lista.length === 1) return folhaNovoRecorrente(lista[0], refId, desenhar);
      const pr = abrirFolha('Escolha o item recorrente', `<div class="menu-lista">${lista.map((it) => `<button type="button" class="btn" data-pick-rec="${esc(it.id)}">${esc(it.nome)} <span class="mudo num">${fmtKcal(it.n?.kcal || 0)} kcal</span></button>`).join('')}</div>`);
      pr.onclick = (ev2) => {
        const pk = ev2.target.closest('[data-pick-rec]');
        if (!pk) return;
        const chosen = lista.find((x) => x.id === pk.dataset.pickRec);
        if (chosen) { fecharFolha(); setTimeout(() => folhaNovoRecorrente(chosen, refId, desenhar), 250); }
      };
    });
    if (op === 'copiar') { fecharFolha(); copiarDeOntem(refId); }
    if (op === 'copiar-dias' || op === 'copiar-dia') depois(() => import('./copiar-dias.js').then((m) =>
      m.folhaCopiarDias(dia, { refId: op === 'copiar-dias' ? refId : null, nomeRef, aoTerminar: desenhar })));
    if (op === 'fotos') folhaFotos(estado.dataAtual, refId, nomeRef, desenhar);
    if (op === 'scan') depois(() => lerCodigoPara(refId));
  };
}

/** Copia de ontem: a refeição `refId` ou o dia inteiro (null). Acrescenta, não substitui. */
async function copiarDeOntem(refId) {
  const ontem = await lerDia(somarDias(estado.dataAtual, -1));
  const antes = dia;
  const { dia: d, n } = copiarPara(dia, ontem, refId);
  if (!n) return aviso(refId ? 'Essa refeição estava vazia no dia anterior.' : 'O dia anterior está vazio.');
  await gravarDia(d);
  await desenhar();
  aviso(`${n} item(ns) copiado(s)`, { acao: async () => { await gravarDia(antes); desenhar(); } });
}

/** Adição rápida (novo ou editar item rápido existente). */
function folhaRapida(item, refId) {
  const n = item?.n || {};
  const campos = [['kcal', 'Calorias (kcal)*'], ['prot', 'Proteína (g)'], ['carb', 'Carboidrato (g)'], ['gord', 'Gordura (g)'], ['fibra', 'Fibra (g)'], ['sodio_mg', 'Sódio (mg)']];
  const val = (k) => (item ? (k === 'fibra' || k === 'sodio_mg') && item.falta?.includes(k) ? '' : fmtNum(Math.round(n[k] * 10) / 10) : '');
  const p = abrirFolha(item ? 'Editar adição rápida' : 'Adição rápida', `<form id="fq" novalidate>
    <label class="campo"><span>Descrição (opcional)</span><input type="text" name="nome" maxlength="60" value="${esc(item?.rapido && item.nome !== 'Adição rápida' ? item.nome : '')}" placeholder="ex.: almoço no restaurante (estimado)"></label>
    <div class="grade2">${campos.map(([k, r]) => `<label class="campo"><span>${r}</span><input type="text" inputmode="decimal" name="${k}" value="${val(k)}"></label>`).join('')}</div>
    <label class="campo"><span>Refeição</span><select name="ref">${estado.config.refeicoes.map((r) => `<option value="${r.id}" ${r.id === refId ? 'selected' : ''}>${esc(r.nome)}</option>`).join('')}</select></label>
    <p class="nota alerta" id="av" hidden></p><p class="erro" id="erro"></p>
    <button class="btn prim bloco">${item ? 'Salvar' : 'Adicionar'}</button></form>`);
  const f = $('#fq', p);
  let confirmado = false;
  f.oninput = () => { confirmado = false; };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const v = {};
    for (const [k] of campos) { const t = f[k].value.trim(); v[k] = t === '' ? null : lerNumero(t); }
    const erro = v.kcal == null || Number.isNaN(v.kcal) ? 'Informe as calorias.'
      : Object.values(v).some((x) => Number.isNaN(x)) ? 'Há um número inválido.'
      : Object.values(v).some((x) => x != null && x < 0) ? 'Valores não podem ser negativos.'
      : v.kcal > 10000 ? 'Mais de 10000 kcal num item parece engano.' : '';
    $('#erro', p).textContent = erro;
    if (erro) return;
    // kcal muito acima do padrão do usuário também pede confirmação (avaliarSuspeito com 100 g = valor digitado)
    const av = avisoKcalMacros({ kcal: v.kcal, prot: v.prot ?? 0, carb: v.carb ?? 0, gord: v.gord ?? 0 })
      || avaliarSuspeito({ nome: 'adição rápida', kcal: v.kcal }, 100, await contextoSuspeito(null).catch(() => ({})));
    if (av && (v.prot != null || v.carb != null || v.gord != null) && !confirmado) {
      $('#av', p).textContent = av + ' Toque de novo para confirmar.'; $('#av', p).hidden = false; confirmado = true; return;
    }
    const novo = { ...criarItemRapido({ nome: f.nome.value.trim(), ...v }), ...(item ? { id: item.id } : {}) };
    const novaRef = f.ref.value;
    const nomeDest = estado.config.refeicoes.find((r) => r.id === novaRef)?.nome || 'Refeição';
    const atual = await lerDia(estado.dataAtual);
    let d;
    if (item && novaRef !== refId) d = moverItem(atual, refId, novaRef, nomeDest, item.id, novo).dia;
    else if (item) d = substituirItem(atual, refId, novo);
    else d = adicionarItem(atual, novaRef, nomeDest, novo);
    await gravarDia(d);
    fecharFolha();
    desenhar();
  };
}

async function apagar(refId, itemId) {
  const antes = await lerDia(estado.dataAtual);
  const nomeRef = refeicoesDoDia(antes, estado.config.refeicoes).find((r) => r.id === refId)?.nome || 'Refeição';
  const { dia: d, removido } = removerItem(antes, refId, itemId);
  if (!removido) return;
  dia = d;
  await gravarDia(d);
  await desenhar();
  // Desfazer com novo id evita colisão com tombstone já sincronizado no servidor
  aviso(`${removido.nome} apagado`, {
    acao: async () => {
      const cur = await lerDia(estado.dataAtual);
      const restaurado = { ...structuredClone(removido), id: uid() };
      await gravarDia(adicionarItem(cur, refId, nomeRef, restaurado));
      desenhar();
    },
  });
}

function abrirDetalhe() {
  return detalheDia(dia, meta, { rotulo: rotuloData(estado.dataAtual), alvoProt: alvoProtRef });
}

// ---------- Etiquetas e nota do dia ----------

function blocoRecorrentes() {
  const recs = recorrentesDoDia(estado.config?.recorrentes || [], estado.dataAtual, dia);
  if (!recs.length) return '';
  const pendentes = recs.filter((r) => !r.jaLancado);
  return `<section class="card rec-card" data-bloco="recorrentes" aria-label="Itens recorrentes">
    <div class="rec-head">
      <span class="rec-tit">${ic('rotate-ccw', 'p')} <b>Recorrentes de hoje</b></span>
      <div class="rec-head-acoes">
        ${pendentes.length >= 2 ? `<button type="button" class="chip-tog" data-lancar-todos-rec>${ic('plus', 'p')} Lançar todos (${pendentes.length})</button>` : ''}
        <button type="button" class="chip-tog" data-gerenciar-rec aria-label="Gerenciar itens recorrentes">${ic('sliders-horizontal', 'p')} Gerenciar</button>
      </div>
    </div>
    <div class="rec-chips">
      ${recs.map((r) => `<button type="button" class="rec-chip${r.jaLancado ? ' feito' : ''}" data-lancar-rec="${esc(r.id)}" ${r.jaLancado ? 'disabled' : ''} aria-label="${r.jaLancado ? 'Já lançado: ' : 'Lançar '}${esc(r.nome)}">
        ${ic(r.jaLancado ? 'check' : 'plus', 'p')} <span>${esc(r.nome.split(',')[0])}</span>
      </button>`).join('')}
    </div>
  </section>`;
}

async function lancarRecorrenteUnico(recId) {
  const recs = recorrentesDoDia(estado.config?.recorrentes || [], estado.dataAtual, dia);
  const rec = recs.find((r) => r.id === recId);
  if (!rec || rec.jaLancado) return;
  const refs = refeicoesDoDia(dia, estado.config.refeicoes);
  const nomeRef = refs.find((r) => r.id === rec.refId)?.nome || refs[0]?.nome || 'Refeição';
  const refId = refs.some((r) => r.id === rec.refId) ? rec.refId : (refs[0]?.id || 'cafe');
  const antes = dia;
  const novo = criarItemDeRecorrente(rec);
  const depois = adicionarItem(dia, refId, nomeRef, novo);
  await gravarDia(depois);
  const sodioAl = verificarSodioAlto(antes, depois, { adicionados: [novo] });
  vibrar(10);
  await desenhar();
  aviso(`${rec.nome.split(',')[0]} → ${nomeRef}`, {
    sub: mensagemAlertaSodio(sodioAl),
    ms: sodioAl ? 5000 : 3000,
    acao: async () => { await gravarDia(antes); desenhar(); },
  });
}

async function lancarTodosRecorrentes() {
  const recs = recorrentesDoDia(estado.config?.recorrentes || [], estado.dataAtual, dia).filter((r) => !r.jaLancado);
  if (!recs.length) return;
  const refs = refeicoesDoDia(dia, estado.config.refeicoes);
  const antes = dia;
  let d = antes;
  const adicionados = [];
  for (const rec of recs) {
    const refId = refs.some((r) => r.id === rec.refId) ? rec.refId : (refs[0]?.id || 'cafe');
    const nomeRef = refs.find((r) => r.id === refId)?.nome || 'Refeição';
    const item = criarItemDeRecorrente(rec);
    d = adicionarItem(d, refId, nomeRef, item);
    adicionados.push(item);
  }
  await gravarDia(d);
  const sodioAl = verificarSodioAlto(antes, d, { adicionados });
  vibrar(12);
  await desenhar();
  aviso(`${adicionados.length} recorrente(s) lançado(s)`, {
    sub: mensagemAlertaSodio(sodioAl),
    ms: sodioAl ? 5000 : 3000,
    acao: async () => { await gravarDia(antes); desenhar(); },
  });
}

async function alternarPlantao() {
  const ativo = !ehPlantao(dia);
  const tags = new Set(dia.tags || []);
  if (ativo) tags.add('plantao'); else tags.delete('plantao');
  const prontidao = normalizarProntidao({ ...(dia.prontidao || {}), plantao: ativo, ts: Date.now() });
  const novo = { ...dia, tags: [...tags], prontidao };
  await gravarDia(novo);
  vibrar(8);
  await desenhar();
  aviso(ativo ? 'Modo Plantão ativo · horários flexíveis' : 'Modo Plantão desativado');
}

function resumoProntidaoCurto(d) {
  const p = d?.prontidao;
  if (!p) return 'Prontidão';
  const partes = [];
  if (p.sono === 'bom') partes.push('Sono bom');
  else if (p.sono === 'medio') partes.push('Sono médio');
  else if (p.sono === 'ruim') partes.push('Sono ruim');
  if (p.dor) partes.push(p.dor[0].toUpperCase() + p.dor.slice(1));
  if (p.ciclo) partes.push(FASES_CICLO.find(([id]) => id === p.ciclo)?.[1] || p.ciclo);
  return partes.length ? partes.join(' · ') : 'Prontidão';
}

function folhaProntidao() {
  const pAtual = normalizarProntidao(dia.prontidao || { plantao: ehPlantao(dia) });
  let sono = pAtual.sono;
  let dor = pAtual.dor;
  let plantao = pAtual.plantao;
  let ciclo = pAtual.ciclo;
  const sh = abrirFolha('Prontidão do dia', '<div id="pront-box"></div>');
  const pintar = () => {
    const box = $('#pront-box', sh);
    if (!box) return;
    box.innerHTML = `
      <p class="mudo" style="margin-top:0">3 toques rápidos: cruza com seu peso, gasto real e treino de hoje (sem cobrança em pós-plantão ou retenção hídrica).</p>
      <div class="campo"><span>Sono</span>
        <div class="pront-grid">
          ${[['bom', 'Bom'], ['medio', 'Médio'], ['ruim', 'Ruim']].map(([id, r]) => `<button type="button" class="pront-pill" data-psono="${id}" aria-pressed="${sono === id}">${r}</button>`).join('')}
        </div>
      </div>
      <div class="campo"><span>Dor articular</span>
        <div class="pront-grid">
          ${DORES_ARTICULARES.map(([id, r]) => `<button type="button" class="pront-pill" data-pdor="${esc(id)}" aria-pressed="${dor === id}">${r}</button>`).join('')}
        </div>
      </div>
      <div class="campo"><span>Rotina</span>
        <div class="pront-grid">
          <button type="button" class="pront-pill" data-pplantao="0" aria-pressed="${!plantao}">Normal</button>
          <button type="button" class="pront-pill" data-pplantao="1" aria-pressed="${plantao}">${ic('hospital', 'p')} Plantão</button>
        </div>
      </div>
      <div class="campo"><span>Fase do ciclo (opcional)</span>
        <div class="pront-grid">
          ${FASES_CICLO.map(([id, r]) => `<button type="button" class="pront-pill" data-pciclo="${esc(id)}" aria-pressed="${(ciclo || '') === id}">${r}</button>`).join('')}
        </div>
      </div>
      <button type="button" class="btn prim bloco" style="margin-top:12px" data-psalvar>${ic('check', 'p')} Salvar prontidão</button>`;
    box.onclick = async (ev) => {
      const bs = ev.target.closest('[data-psono]');
      if (bs) { sono = sono === bs.dataset.psono ? null : bs.dataset.psono; return pintar(); }
      const bd = ev.target.closest('[data-pdor]');
      if (bd) { dor = bd.dataset.pdor; return pintar(); }
      const bp = ev.target.closest('[data-pplantao]');
      if (bp) { plantao = bp.dataset.pplantao === '1'; return pintar(); }
      const bc = ev.target.closest('[data-pciclo]');
      if (bc) { ciclo = bc.dataset.pciclo || null; return pintar(); }
      if (ev.target.closest('[data-psalvar]')) {
        const tags = new Set(dia.tags || []);
        if (plantao) tags.add('plantao'); else tags.delete('plantao');
        if (sono === 'ruim') tags.add('sono'); else if (pAtual.sono === 'ruim') tags.delete('sono');
        const novo = { ...dia, tags: [...tags], prontidao: normalizarProntidao({ sono, dor, plantao, ciclo, ts: Date.now() }) };
        await gravarDia(novo);
        fecharFolha();
        await desenhar();
        aviso('Prontidão salva');
      }
    };
  };
  pintar();
}

function faixaEtiquetas() {
  const tags = dia.tags || [];
  const extra = Number(estado.metas.treinoExtra) || 0;
  const temTreino = tags.includes('treino') || treinouNoDia;
  const emPlantao = ehPlantao(dia);
  const outros = tags.filter((t) => t !== 'treino' && t !== 'plantao').map((t) => ETIQUETAS.find(([id]) => id === t)?.[1] || t);
  const prontRot = resumoProntidaoCurto(dia);
  return `<div class="etiquetas-dia" data-bloco="etiquetas">
    ${temTreino ? `<span class="chip">${ic('dumbbell', 'p')} Treino${extra ? ` +${fmtKcal(extra)} kcal` : ''}</span>` : ''}
    <button type="button" class="chip-tog${emPlantao ? ' plantao-on' : ''}" data-toggle-plantao aria-pressed="${emPlantao}">${ic('hospital', 'p')} ${emPlantao ? 'Modo Plantão' : 'Plantão'}</button>
    <button type="button" class="chip-tog" data-prontidao aria-label="Registrar prontidão do dia">${ic('activity', 'p')} ${esc(prontRot)}</button>
    ${outros.map((r) => `<span class="chip">${esc(r)}</span>`).join('')}
    <button class="chip-tog" data-nota aria-label="Nota e etiquetas do dia">${dia.nota ? ic('notebook-pen', 'p') + ' ' + esc(dia.nota.slice(0, 28)) + (dia.nota.length > 28 ? '…' : '') : ic('notebook-pen', 'p') + ' Nota'}</button>
    ${emPlantao ? '<span class="mudo plantao-selo">horários flexíveis</span>' : ''}</div>`;
}

function folhaNota() {
  const tags = new Set(dia.tags || []);
  const p = abrirFolha('Nota do dia', `<form id="fn" novalidate>
    <div class="etiquetas-dia">${ETIQUETAS.map(([id, r, i]) => `<button type="button" class="chip-tog" data-tag="${id}" aria-pressed="${tags.has(id)}">${ic(i, 'p')} ${r}</button>`).join('')}</div>
    <label class="campo"><span>Nota (opcional)</span><textarea name="nota" rows="3" maxlength="300" placeholder="ex.: treino de perna; jantar fora">${esc(dia.nota || '')}</textarea></label>
    <p class="mudo">Etiquetas e notas aparecem no calendário e no relatório semanal do Progresso, para explicar dias fora da curva.</p>
    <button class="btn prim bloco">Salvar</button></form>`);
  p.onclick = (e) => {
    const b = e.target.closest('[data-tag]');
    if (!b) return;
    const on = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', on);
    if (on) tags.add(b.dataset.tag); else tags.delete(b.dataset.tag);
  };
  $('#fn', p).onsubmit = async (e) => {
    e.preventDefault();
    const d = structuredClone(dia);
    d.tags = ETIQUETAS.map(([id]) => id).filter((id) => tags.has(id));
    d.nota = e.target.nota.value.trim();
    if (d.prontidao || tags.has('plantao') || tags.has('sono')) {
      const pBase = { ...(d.prontidao || {}) };
      pBase.plantao = tags.has('plantao');
      if (!tags.has('sono') && pBase.sono === 'ruim') pBase.sono = null;
      else if (tags.has('sono') && !pBase.sono) pBase.sono = 'ruim';
      pBase.ts = Date.now();
      d.prontidao = normalizarProntidao(pBase);
    }
    if (!d.tags.length) delete d.tags;
    if (!d.nota) delete d.nota;
    await gravarDia(d);
    fecharFolha();
    desenhar();
  };
}
