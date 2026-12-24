// views/especialista-ui.js — Interface unificada de Personal Trainer IA (Treino) e Nutricionista IA (Nutrição)
// com memória longitudinal integrada (treino + dieta + corpo + despensa + fatos duráveis sincronizados no Drive).

import { db } from '../db.js';
import { estado, salvarConfig, pesoAtual, lerDia } from '../state.js';
import { ic } from '../icones.js';
import { esc, aviso, abrirFolha } from '../ui.js';
import { chaveData, somarDias, fmtKcal, fmtMacro, fmtNum, idadeEm } from '../utils.js';
import { metaDoDia } from '../goals.js';
import { diaTeveTreino } from '../diary.js';
import { carregarBase } from '../foods.js';
import { analisarSaudePeriodo } from '../nutri-plus.js';
import { motorIA, conversarEspecialista, lerPerfilModelo } from '../ia.js';
import { montarDossieIntegrado, mesclarFatosMemoria, adicionarMensagemHistorico, resumirCatalogoPersonal } from '../coach-memoria.js';
import { montarCatalogo, EQUIPAMENTOS_PADRAO, buscarExercicio } from '../exercicios.js';
import { ordenarSessoes, calcularFadigaAoVivo } from '../treino.js';

const CHIPS = {
  personal: [
    'Monte meu treino de hoje pela ciência, fadiga e prioridades',
    'Só tenho 30 min hoje — adapte meu próximo treino',
    'Revise minhas rotinas e diga o que manter ou variar',
    'Audite meu volume semanal e diga se preciso de deload',
  ],
  nutricionista: [
    'Monte refeições para fechar meu dia de hoje',
    'Cruze meus exames com minha dieta e sugira ajustes',
    'Monte minha lista de compras saudável para a semana',
    'Ajuste minhas metas pelo meu peso, treino e fase atual',
  ],
};

function lerMemoria() {
  const m = estado.config.iaMemoria || {};
  return {
    fatos: Array.isArray(m.fatos) ? m.fatos : [],
    personal: Array.isArray(m.personal) ? m.personal : [],
    nutricionista: Array.isArray(m.nutricionista) ? m.nutricionista : [],
  };
}

function fmtResposta(txt) {
  const linhas = esc(String(txt || '')).split('\n');
  let html = '';
  let emLista = false;
  for (const raw of linhas) {
    const l = raw.trim().replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    if (!l) {
      if (emLista) { html += '</ul>'; emLista = false; }
      continue;
    }
    if (/^[-•*]\s+/.test(l)) {
      if (!emLista) { html += '<ul>'; emLista = true; }
      html += `<li>${l.replace(/^[-•*]\s+/, '')}</li>`;
    } else {
      if (emLista) { html += '</ul>'; emLista = false; }
      html += `<p>${l}</p>`;
    }
  }
  if (emLista) html += '</ul>';
  return html || `<p>${esc(txt)}</p>`;
}

async function montarDossieAtual(catExtra = null, { papel = 'personal' } = {}) {
  const hoje = chaveData();
  const [diaryRows, waterRows, weightRows, pantryRows, workoutRows, routineRows, pAtual, exames, ativoIdb, evalRows, diaHoje, baseRes] = await Promise.all([
    db.getAll('diary').catch(() => []),
    db.getAll('water').catch(() => []),
    db.getAll('weights').catch(() => []),
    db.getAll('pantry').catch(() => []),
    db.getAll('workouts').catch(() => []),
    db.getAll('routines').catch(() => []),
    pesoAtual().catch(() => 0),
    db.get('kv', 'exames').catch(() => []),
    db.get('kv', 'treinoAtivo').catch(() => null),
    db.getAll('evaluations').catch(() => []),
    lerDia(hoje).catch(() => null),
    papel === 'nutricionista' ? carregarBase().catch(() => ({ foods: [] })) : Promise.resolve({ foods: [] }),
  ]);
  const cat = catExtra || montarCatalogo(estado.config.treino?.exerciciosCustom);
  const sessoes = ordenarSessoes(workoutRows.map(([, v]) => v).filter(Boolean));
  const rotinas = routineRows.map(([, v]) => v).filter(Boolean);
  const avaliacoes = evalRows.map(([, v]) => v).filter(Boolean);
  const ativoLocal = (() => { try { return JSON.parse(localStorage.getItem('treinoAtivo') || 'null'); } catch { return null; } })();
  const ativoBruto = ativoLocal && ativoIdb
    ? ((Number(ativoIdb._salvoEm) || 0) > (Number(ativoLocal._salvoEm) || 0) ? ativoIdb : ativoLocal)
    : (ativoLocal || ativoIdb || null);
  const sessaoAtiva = ativoBruto && !(ativoBruto.id && sessoes.some((s) => s?.id === ativoBruto.id)) ? ativoBruto : null;
  const fadiga = calcularFadigaAoVivo(sessoes, sessaoAtiva, Date.now(), cat);
  const mem = lerMemoria();
  const examesArr = Array.isArray(exames) ? exames : [];

  let saudeResumo = null;
  if (papel === 'nutricionista' && diaryRows.length) {
    try {
      const ini = somarDias(hoje, -6);
      const diarios7 = diaryRows.map(([, d]) => d).filter((d) => d?.data >= ini && d?.data <= hoje);
      if (diarios7.length) {
        const pesoRef = pAtual || estado.perfil?.peso || 75;
        const idadeRef = estado.perfil?.nascimento ? idadeEm(estado.perfil.nascimento) : (estado.perfil?.idade || 30);
        const metaFn = (dt) => metaDoDia(estado.metas, dt, pesoRef, { treino: diaTeveTreino(diarios7.find((x) => x.data === dt), dt, workoutRows) });
        const a7 = analisarSaudePeriodo(diarios7, waterRows, metaFn, {
          sexo: estado.perfil?.sexo || 'M',
          idade: idadeRef,
          peso: pesoRef,
          foods: Array.isArray(baseRes?.foods) ? baseRes.foods : [],
          exames: examesArr,
          calorAgua: !!estado.config.agua?.calor,
          treinoHoje: diaTeveTreino(diaHoje, hoje, workoutRows),
        });
        saudeResumo = {
          qualidadeMedia: a7.qualidadeMedia,
          novaPctKcal: a7.novaPctKcal,
          plantasSemanaEst: a7.plantasSemanaEst,
          lacunasTop: (a7.lacunas || []).slice(0, 4).map((l) => `${l.nome} (${l.pct}%)`),
        };
      }
    } catch {}
  }

  const dossie = montarDossieIntegrado({
    perfil: estado.perfil ? { ...estado.perfil, peso: pAtual || estado.perfil.peso } : null,
    metas: estado.metas,
    config: estado.config,
    dias: diaryRows,
    diarioHoje: diaHoje,
    aguas: waterRows,
    pesos: weightRows,
    despensa: pantryRows,
    sessoes,
    sessaoAtiva,
    rotinas,
    fadiga,
    catalogo: cat,
    memoriaLonga: mem.fatos,
    exames: examesArr,
    avaliacoes,
    saudeResumo,
  });
  return { dossie, cat, nTreinos: sessoes.length, nDias: diaryRows.length };
}

function abrirFolhaMemoria(aoAlterar) {
  const mem = lerMemoria();
  const p = abrirFolha('Memória integrada da IA', `
    <p class="mudo" style="margin-top:0">Fatos que o Personal IA e o Nutricionista IA lembram sempre (sincronizados no seu Google Drive junto com o resto do app).</p>
    <div id="mem-lista" class="tr-grupo" style="margin-bottom:12px"></div>
    <form id="mem-form" style="display:flex;gap:8px">
      <input type="text" id="mem-novo" maxlength="160" style="font-size:16px" placeholder="Ex.: Desconforto no ombro direito no supino reto">
      <button type="submit" class="btn prim peq" style="flex:none">Salvar</button>
    </form>`);
  const pintar = () => {
    const fatos = lerMemoria().fatos;
    const box = p.querySelector('#mem-lista');
    box.innerHTML = fatos.length
      ? fatos.map((f, i) => `<div class="tr-cel sem-ic" style="gap:8px">
          <span class="tr-cel-txt"><span style="font-size:14px">${esc(f)}</span></span>
          <button type="button" class="ico" data-rem-fato="${i}" aria-label="Esquecer fato">${ic('trash-2', 'p')}</button>
        </div>`).join('')
      : '<div class="tr-vazio">Nenhum fato salvo ainda. A IA vai aprendendo automaticamente durante as conversas ou você pode adicionar abaixo.</div>';
    box.querySelectorAll('[data-rem-fato]').forEach((b) => {
      b.onclick = async () => {
        const atual = lerMemoria();
        atual.fatos.splice(Number(b.dataset.remFato), 1);
        estado.config.iaMemoria = atual;
        await salvarConfig();
        pintar();
        aoAlterar?.();
      };
    });
  };
  pintar();
  p.querySelector('#mem-form').onsubmit = async (e) => {
    e.preventDefault();
    const inp = p.querySelector('#mem-novo');
    const txt = inp.value.trim();
    if (!txt) return;
    const atual = lerMemoria();
    atual.fatos = mesclarFatosMemoria(atual.fatos, [txt]);
    estado.config.iaMemoria = atual;
    await salvarConfig();
    inp.value = '';
    pintar();
    aoAlterar?.();
  };
}

export async function renderEspecialista(container, {
  papel = 'personal',
  aoIniciarTreino = null,
  aoSalvarRotina = null,
  aoAtualizarRotina = null,
  aoAplicarAjusteTreino = null,
  aoLancarRefeicao = null,
  aoAdicionarCompras = null,
  aoAjustarMetas = null,
  rotinas = null,
  catalogo = null,
  perguntaInicial = null,
} = {}) {
  const titulo = papel === 'personal' ? 'Personal IA' : 'Nutricionista IA';
  const sub = papel === 'personal'
    ? 'Lê seus treinos, fadiga ao vivo, consistência, rotinas, dieta, avaliação corporal e equipamentos. Foco em hipertrofia baseada em evidências, coordenação de corpo inteiro, técnica e progressão.'
    : 'Lê o que falta no seu dia hoje, últimos 14 dias de dieta, exames, qualidade nutricional, água, despensa e treinos.';
  const [motor, ctx] = await Promise.all([motorIA(), montarDossieAtual(catalogo, { papel })]);
  let dossie = ctx.dossie;
  const cat = ctx.cat;
  let carregando = false;
  let erroUltimo = '';

  const rotuloMotor = motor === 'ponte'
    ? 'Ponte Privada (seu PC)'
    : motor === 'gemini'
      ? (lerPerfilModelo() === 'rapido' ? 'Gemini Flash-Lite' : 'Gemini Flash')
      : motor === 'local'
        ? 'IA local do Chrome'
        : 'IA não configurada';

  const htmlPlanoNutri = (pl, i) => {
    if (!pl) return '';
    const blocos = [];
    if (Array.isArray(pl.refeicoes) && pl.refeicoes.length) {
      pl.refeicoes.forEach((ref, ri) => {
        const totKcal = Math.round((ref.itens || []).reduce((a, x) => a + (Number(x.kcal) || 0), 0));
        const totP = Math.round((ref.itens || []).reduce((a, x) => a + (Number(x.prot) || 0), 0) * 10) / 10;
        const totC = Math.round((ref.itens || []).reduce((a, x) => a + (Number(x.carb) || 0), 0) * 10) / 10;
        const totG = Math.round((ref.itens || []).reduce((a, x) => a + (Number(x.gord) || 0), 0) * 10) / 10;
        blocos.push(`<div class="esp-plano-card">
          <div class="esp-treino-h">
            <b>${esc(ref.titulo)}</b>
            <small>${fmtKcal(totKcal)} kcal · P ${fmtMacro(totP)} · C ${fmtMacro(totC)} · G ${fmtMacro(totG)}</small>
          </div>
          <ul class="esp-plano-lista">${(ref.itens || []).map((it) => `<li>
            <span>${esc(it.nome)}</span>
            <small class="num">${fmtNum(Math.round(it.g || 100))} g · ${fmtKcal(it.kcal)} kcal</small>
          </li>`).join('')}</ul>
          ${ref.justificativa ? `<small class="esp-treino-mot">${esc(ref.justificativa)}</small>` : ''}
          ${aoLancarRefeicao ? `<div class="esp-treino-acoes">
            <button type="button" class="hv-btn-azul esp-start-btn" data-esp-lancar-ref="${i}:${ri}">${ic('plus', 'p')} Lançar no Diário</button>
          </div>` : ''}
        </div>`);
      });
    }
    if (Array.isArray(pl.itensComprar) && pl.itensComprar.length) {
      blocos.push(`<div class="esp-plano-card">
        <div class="esp-treino-h">
          <b>Lista de compras sugerida</b>
          <small>${pl.itensComprar.length} ${pl.itensComprar.length === 1 ? 'item' : 'itens'}</small>
        </div>
        <ul class="esp-plano-lista">${pl.itensComprar.map((it) => `<li>
          <span>${esc(it.nome)}</span>
          ${it.motivo ? `<small>${esc(it.motivo)}</small>` : ''}
        </li>`).join('')}</ul>
        ${aoAdicionarCompras ? `<div class="esp-treino-acoes">
          <button type="button" class="hv-btn-azul esp-start-btn" data-esp-compras="${i}">${ic('list-checks', 'p')} Adicionar todos à lista</button>
        </div>` : ''}
      </div>`);
    }
    if (pl.metaSugerida?.kcal) {
      const ms = pl.metaSugerida;
      const macrosTxt = [
        ms.prot != null ? `P ${fmtNum(ms.prot)} g` : '',
        ms.carb != null ? `C ${fmtNum(ms.carb)} g` : '',
        ms.gord != null ? `G ${fmtNum(ms.gord)} g` : '',
      ].filter(Boolean).join(' · ');
      blocos.push(`<div class="esp-plano-card esp-meta-box">
        <div class="esp-treino-h">
          <b>Meta diária sugerida: ${fmtKcal(ms.kcal)} kcal</b>
          ${macrosTxt ? `<small>${macrosTxt}</small>` : ''}
        </div>
        ${ms.motivo ? `<small class="esp-treino-mot">${esc(ms.motivo)}</small>` : ''}
        ${aoAjustarMetas ? `<div class="esp-treino-acoes">
          <button type="button" class="hv-btn-azul esp-start-btn" data-esp-meta="${i}">${ic('sliders-horizontal', 'p')} Aplicar meta</button>
        </div>` : ''}
      </div>`);
    }
    return blocos.join('');
  };

  const htmlAjusteTreino = (aj, i) => {
    if (!aj || (!aj.iniciarDeload && !aj.metasVolume?.length)) return '';
    return `<div class="esp-ajuste-card">
      <div class="esp-treino-h">
        <b>Ajuste sugerido no planejamento</b>
        ${aj.motivo ? `<small>${esc(aj.motivo)}</small>` : ''}
      </div>
      <ul class="esp-plano-lista">
        ${aj.iniciarDeload ? '<li><span>Semana de deload (descarga)</span><small>Reduz séries e fadiga por 7 dias</small></li>' : ''}
        ${(aj.metasVolume || []).map((mv) => `<li><span>${esc(mv.grupo)}</span><small class="num">${mv.seriesSemana} sér./sem</small></li>`).join('')}
      </ul>
      ${aoAplicarAjusteTreino ? `<div class="esp-treino-acoes">
        <button type="button" class="hv-btn-azul esp-start-btn" data-esp-ajuste="${i}">${ic('sliders-horizontal', 'p')} Aplicar ajuste</button>
      </div>` : ''}
    </div>`;
  };

  const obterRotinas = () => {
    const r = typeof rotinas === 'function' ? rotinas() : rotinas;
    return Array.isArray(r) ? r : [];
  };
  const executarBotao = async (btn, fn) => {
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    try { await fn(); } finally { if (btn.isConnected) btn.disabled = false; }
  };

  const pintar = () => {
    const mem = lerMemoria();
    const msgs = mem[papel] || [];
    const listaRotinas = obterRotinas();
    container.innerHTML = `<div class="esp-wrap">
      <div class="esp-bar">
        <div class="esp-bar-info">
          <b>${ic('sparkles', 'p')} ${titulo}</b>
          <small>${esc(rotuloMotor)} · ${mem.fatos.length} fatos · ${ctx.nTreinos} treinos · ${ctx.nDias} dias</small>
        </div>
        <div class="esp-bar-acoes">
          <button type="button" class="hv-pill" data-esp-mem>${ic('notebook-pen', 'p')} Memória</button>
          ${msgs.length ? '<button type="button" class="hv-pill" data-esp-limpar>Limpar</button>' : ''}
        </div>
      </div>

      ${!motor ? `<div class="esp-aviso">
        <p style="margin:0 0 8px"><b>IA ainda não conectada neste aparelho:</b> entre na sua conta Google no topo do app (a IA do servidor já está ativa) ou ligue a Ponte Privada em Configurações › IA.</p>
        <a class="btn peq prim" href="#config">Ir para Configurações</a>
      </div>` : ''}

      <div class="esp-chat" id="esp-chat" role="log" aria-live="polite">
        ${!msgs.length ? `<div class="esp-vazio">
          <p class="mudo" style="margin:0 0 10px">${esc(sub)}</p>
          <div class="esp-chips">${(CHIPS[papel] || []).map((c) => `<button type="button" class="esp-chip" data-esp-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>
        </div>` : msgs.map((m, i) => {
          const rotinaAlvo = papel === 'personal' && m.treinoSugerido?.rotinaAlvoId
            ? listaRotinas.find((r) => r.id === m.treinoSugerido.rotinaAlvoId)
            : null;
          return `
          <article class="esp-msg ${m.papel === 'usuario' ? 'usr' : 'ia'}">
            ${m.papel === 'usuario' ? `<p>${esc(m.texto)}</p>` : fmtResposta(m.texto)}
            ${m.aprendizados?.length ? `<details class="esp-learn"><summary>${ic('sparkles', 'p')} Base científica / Para aprender (${m.aprendizados.length})</summary>
              <ul>${m.aprendizados.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>
            </details>` : ''}
            ${papel === 'personal' && m.treinoSugerido?.exercicios?.length ? `<div class="esp-treino-card">
              <div class="esp-treino-h">
                <b>${esc(m.treinoSugerido.nome)}</b>
                ${m.treinoSugerido.objetivoBloco ? `<small>${esc(m.treinoSugerido.objetivoBloco)}</small>` : ''}
              </div>
              <ol class="esp-treino-lista">${m.treinoSugerido.exercicios.map((ex) => {
                const def = buscarExercicio(ex.id, cat);
                const nomeEx = def?.nome || ex.id;
                const serQtd = Math.max(1, Math.min(8, Math.round(Number(ex.series) || 3)));
                const rMin = Math.max(1, Math.min(30, Math.round(Number(ex.repsMin) || 8)));
                const rMax = Math.max(rMin, Math.min(40, Math.round(Number(ex.repsMax) || 12)));
                const faixa = `${rMin}–${rMax}`;
                return `<li>
                  <div class="esp-treino-ex"><b>${esc(nomeEx)}</b><span>${serQtd}×${faixa}</span></div>
                  ${ex.motivo ? `<small class="esp-treino-mot">${esc(ex.motivo)}</small>` : ''}
                  ${ex.execucao ? `<small class="esp-treino-exec">Execução: ${esc(ex.execucao)}</small>` : ''}
                </li>`;
              }).join('')}</ol>
              <div class="esp-treino-acoes">
                ${aoIniciarTreino ? `<button type="button" class="hv-btn-azul esp-start-btn" data-esp-treino="${i}">${ic('play', 'p')} Iniciar treino</button>` : ''}
                ${aoAtualizarRotina && rotinaAlvo ? `<button type="button" class="hv-pill" data-esp-atualizar="${i}">${ic('rotate-ccw', 'p')} Atualizar rotina</button>` : ''}
                ${aoSalvarRotina ? `<button type="button" class="hv-pill" data-esp-salvar="${i}">${ic('save', 'p')} ${rotinaAlvo ? 'Salvar como nova' : 'Salvar rotina'}</button>` : ''}
              </div>
            </div>` : ''}
            ${papel === 'personal' ? htmlAjusteTreino(m.ajusteTreino, i) : ''}
            ${papel === 'nutricionista' ? htmlPlanoNutri(m.planoSugerido, i) : ''}
          </article>`;
        }).join('')}
        ${erroUltimo ? `<article class="esp-msg ia esp-msg-erro"><p>${esc(erroUltimo)}</p></article>` : ''}
        ${carregando ? '<article class="esp-msg ia"><p class="mudo">Analisando seus dados e a literatura…</p></article>' : ''}
      </div>

      ${msgs.length ? `<div class="esp-chips scroll">${(CHIPS[papel] || []).map((c) => `<button type="button" class="esp-chip" data-esp-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}

      <form class="esp-form" id="esp-form">
        <input type="text" id="esp-inp" maxlength="600" placeholder="${papel === 'personal' ? 'Pergunte ao Personal IA…' : 'Pergunte ao Nutricionista IA…'}" ${carregando ? 'disabled' : ''}>
        <button type="submit" class="btn prim" ${carregando ? 'disabled' : ''}>Enviar</button>
      </form>
    </div>`;

    const chat = container.querySelector('#esp-chat');
    if (chat) chat.scrollTop = chat.scrollHeight;

    container.querySelector('[data-esp-mem]').onclick = () => abrirFolhaMemoria(pintar);
    const limp = container.querySelector('[data-esp-limpar]');
    if (limp) limp.onclick = async () => {
      erroUltimo = '';
      const m = lerMemoria();
      m[papel] = [];
      estado.config.iaMemoria = m;
      await salvarConfig();
      pintar();
      aviso('Conversa limpa (memória de longo prazo preservada).');
    };
    container.querySelectorAll('[data-esp-chip]').forEach((b) => {
      b.onclick = () => enviar(b.dataset.espChip);
    });
    container.querySelectorAll('[data-esp-treino]').forEach((b) => {
      b.onclick = () => executarBotao(b, async () => {
        const msg = lerMemoria()[papel][Number(b.dataset.espTreino)];
        if (msg?.treinoSugerido && aoIniciarTreino) await aoIniciarTreino(msg.treinoSugerido);
      });
    });
    container.querySelectorAll('[data-esp-salvar]').forEach((b) => {
      b.onclick = () => executarBotao(b, async () => {
        const msg = lerMemoria()[papel][Number(b.dataset.espSalvar)];
        if (msg?.treinoSugerido && aoSalvarRotina) await aoSalvarRotina(msg.treinoSugerido);
      });
    });
    container.querySelectorAll('[data-esp-atualizar]').forEach((b) => {
      b.onclick = () => executarBotao(b, async () => {
        const msg = lerMemoria()[papel][Number(b.dataset.espAtualizar)];
        if (msg?.treinoSugerido && aoAtualizarRotina) await aoAtualizarRotina(msg.treinoSugerido);
      });
    });
    container.querySelectorAll('[data-esp-ajuste]').forEach((b) => {
      b.onclick = () => executarBotao(b, async () => {
        const msg = lerMemoria()[papel][Number(b.dataset.espAjuste)];
        if (msg?.ajusteTreino && aoAplicarAjusteTreino) await aoAplicarAjusteTreino(msg.ajusteTreino);
      });
    });
    container.querySelectorAll('[data-esp-lancar-ref]').forEach((b) => {
      b.onclick = () => executarBotao(b, async () => {
        const [mi, ri] = String(b.dataset.espLancarRef || '').split(':').map(Number);
        const ref = lerMemoria()[papel][mi]?.planoSugerido?.refeicoes?.[ri];
        if (ref && aoLancarRefeicao) await aoLancarRefeicao(ref);
      });
    });
    container.querySelectorAll('[data-esp-compras]').forEach((b) => {
      b.onclick = () => executarBotao(b, async () => {
        const itens = lerMemoria()[papel][Number(b.dataset.espCompras)]?.planoSugerido?.itensComprar;
        if (itens?.length && aoAdicionarCompras) await aoAdicionarCompras(itens);
      });
    });
    container.querySelectorAll('[data-esp-meta]').forEach((b) => {
      b.onclick = () => executarBotao(b, async () => {
        const ms = lerMemoria()[papel][Number(b.dataset.espMeta)]?.planoSugerido?.metaSugerida;
        if (ms && aoAjustarMetas) await aoAjustarMetas(ms);
      });
    });
    container.querySelector('#esp-form').onsubmit = (e) => {
      e.preventDefault();
      const val = container.querySelector('#esp-inp').value.trim();
      if (val) enviar(val);
    };
  };

  const enviar = async (pergunta) => {
    if (carregando || !pergunta) return;
    if (!motor) {
      aviso('Configure sua chave Gemini ou Ponte Privada em Configurações primeiro.');
      return;
    }
    carregando = true;
    erroUltimo = '';
    const histAntes = [...lerMemoria()[papel]];
    const m1 = lerMemoria();
    m1[papel] = adicionarMensagemHistorico(m1[papel], { papel: 'usuario', texto: pergunta });
    estado.config.iaMemoria = m1;
    pintar();
    let textoRestaurar = '';
    try {
      const fresco = await montarDossieAtual(cat, { papel });
      dossie = fresco.dossie;
      const eqUser = Array.isArray(estado.config.equipamentosCasa) && estado.config.equipamentosCasa.length
        ? estado.config.equipamentosCasa
        : EQUIPAMENTOS_PADRAO;
      const cfgT = estado.config.treino || {};
      const eqOpts = { qtdHalteres: cfgT.qtdHalteres === 1 ? 1 : 2, maxHalterKg: Number(cfgT.maxHalterKg) > 0 ? Number(cfgT.maxHalterKg) : null };
      const resumoCat = papel === 'personal' ? resumirCatalogoPersonal(cat, eqUser, eqOpts) : [];
      const resp = await conversarEspecialista({
        papel,
        pergunta,
        dossie,
        historico: histAntes,
        idsCatalogo: cat.map((e) => e.id),
        catalogoResumo: resumoCat,
      });
      const m2 = lerMemoria();
      m2[papel] = adicionarMensagemHistorico(m2[papel], {
        papel: 'ia',
        texto: resp.resposta,
        aprendizados: resp.aprendizados,
        treinoSugerido: resp.treinoSugerido,
        ajusteTreino: resp.ajusteTreino,
        planoSugerido: resp.planoSugerido,
      });
      if (resp.novosFatos?.length) {
        m2.fatos = mesclarFatosMemoria(m2.fatos, resp.novosFatos);
      }
      estado.config.iaMemoria = m2;
      await salvarConfig();
      if (resp.novosFatos?.length) aviso(`Memória atualizada (+${resp.novosFatos.length} fato).`);
    } catch (e) {
      const mRev = lerMemoria();
      mRev[papel] = histAntes;
      estado.config.iaMemoria = mRev;
      erroUltimo = `Não consegui responder agora: ${e?.message || 'erro desconhecido'}`;
      textoRestaurar = pergunta;
    } finally {
      carregando = false;
      pintar();
      if (textoRestaurar) {
        const inp = container.querySelector('#esp-inp');
        if (inp) inp.value = textoRestaurar;
      }
    }
  };

  pintar();
  if (perguntaInicial && String(perguntaInicial).trim()) {
    const q = String(perguntaInicial).trim();
    if (motor) enviar(q);
    else {
      const inp = container.querySelector('#esp-inp');
      if (inp) { inp.value = q; inp.focus(); }
    }
  }
}
