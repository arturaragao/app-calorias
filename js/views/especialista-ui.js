// views/especialista-ui.js — Interface unificada de Personal Trainer IA (Treino) e Nutricionista IA (Nutrição)
// com memória longitudinal integrada (treino + dieta + corpo + despensa + fatos duráveis sincronizados no Drive).

import { db } from '../db.js';
import { estado, salvarConfig, pesoAtual } from '../state.js';
import { ic } from '../icones.js';
import { esc, aviso, abrirFolha, fecharFolha } from '../ui.js';
import { motorIA, conversarEspecialista, lerPerfilModelo } from '../ia.js';
import { montarDossieIntegrado, mesclarFatosMemoria, adicionarMensagemHistorico, resumirCatalogoPersonal } from '../coach-memoria.js';
import { montarCatalogo, EQUIPAMENTOS_PADRAO, buscarExercicio } from '../exercicios.js';
import { ordenarSessoes, calcularFadigaAoVivo } from '../treino.js';

const CHIPS = {
  personal: [
    'Monte meu treino de hoje pela ciência, fadiga e prioridades',
    'Monte um treino de hipertrofia máxima + coordenação de corpo inteiro',
    'Avalie meus últimos treinos: devo manter ou variar exercícios?',
    'Como progredir carga e estética sem me lesionar?',
  ],
  nutricionista: [
    'O que ajustar na minha dieta pelos últimos 14 dias?',
    'Sugira refeições saudáveis com o que tenho em casa',
    'Como melhorar fibras, potássio e longevidade?',
    'Estou comendo proteína suficiente para hipertrofia?',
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

async function montarDossieAtual(catExtra = null) {
  const [diaryRows, waterRows, weightRows, pantryRows, workoutRows, routineRows, pAtual, exames, ativoIdb] = await Promise.all([
    db.getAll('diary').catch(() => []),
    db.getAll('water').catch(() => []),
    db.getAll('weights').catch(() => []),
    db.getAll('pantry').catch(() => []),
    db.getAll('workouts').catch(() => []),
    db.getAll('routines').catch(() => []),
    pesoAtual().catch(() => 0),
    db.get('kv', 'exames').catch(() => []),
    db.get('kv', 'treinoAtivo').catch(() => null),
  ]);
  const cat = catExtra || montarCatalogo(estado.config.treino?.exerciciosCustom);
  const sessoes = ordenarSessoes(workoutRows.map(([, v]) => v).filter(Boolean));
  const rotinas = routineRows.map(([, v]) => v).filter(Boolean);
  const ativoLocal = (() => { try { return JSON.parse(localStorage.getItem('treinoAtivo') || 'null'); } catch { return null; } })();
  const ativoBruto = ativoLocal && ativoIdb
    ? ((Number(ativoIdb._salvoEm) || 0) > (Number(ativoLocal._salvoEm) || 0) ? ativoIdb : ativoLocal)
    : (ativoLocal || ativoIdb || null);
  const sessaoAtiva = ativoBruto && !(ativoBruto.id && sessoes.some((s) => s?.id === ativoBruto.id)) ? ativoBruto : null;
  const fadiga = calcularFadigaAoVivo(sessoes, sessaoAtiva, Date.now(), cat);
  const mem = lerMemoria();
  const dossie = montarDossieIntegrado({
    perfil: estado.perfil ? { ...estado.perfil, peso: pAtual || estado.perfil.peso } : null,
    metas: estado.metas,
    config: estado.config,
    dias: diaryRows,
    aguas: waterRows,
    pesos: weightRows,
    despensa: pantryRows,
    sessoes,
    sessaoAtiva,
    rotinas,
    fadiga,
    catalogo: cat,
    memoriaLonga: mem.fatos,
    exames: Array.isArray(exames) ? exames : [],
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

export async function renderEspecialista(container, { papel = 'personal', aoIniciarTreino = null, aoSalvarRotina = null, catalogo = null, perguntaInicial = null } = {}) {
  const titulo = papel === 'personal' ? 'Personal IA' : 'Nutricionista IA';
  const sub = papel === 'personal'
    ? 'Lê seus treinos, fadiga ao vivo, consistência, dieta, peso e equipamentos. Foco em hipertrofia baseada em evidências, coordenação de corpo inteiro, técnica e progressão.'
    : 'Lê seus últimos 14 dias de dieta, macros, micros, água, despensa e treinos.';
  const [motor, ctx] = await Promise.all([motorIA(), montarDossieAtual(catalogo)]);
  let dossie = ctx.dossie;
  const cat = ctx.cat;
  let carregando = false;

  const rotuloMotor = motor === 'ponte'
    ? 'Ponte Privada (seu PC)'
    : motor === 'gemini'
      ? (lerPerfilModelo() === 'rapido' ? 'Gemini Flash-Lite' : 'Gemini Flash')
      : motor === 'local'
        ? 'IA local do Chrome'
        : 'IA não configurada';

  const pintar = () => {
    const mem = lerMemoria();
    const msgs = mem[papel] || [];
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
        </div>` : msgs.map((m, i) => `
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
                ${aoSalvarRotina ? `<button type="button" class="hv-pill" data-esp-salvar="${i}">${ic('save', 'p')} Salvar rotina</button>` : ''}
              </div>
            </div>` : ''}
          </article>`).join('')}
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
      b.onclick = () => {
        const msg = lerMemoria()[papel][Number(b.dataset.espTreino)];
        if (msg?.treinoSugerido && aoIniciarTreino) aoIniciarTreino(msg.treinoSugerido);
      };
    });
    container.querySelectorAll('[data-esp-salvar]').forEach((b) => {
      b.onclick = () => {
        const msg = lerMemoria()[papel][Number(b.dataset.espSalvar)];
        if (msg?.treinoSugerido && aoSalvarRotina) aoSalvarRotina(msg.treinoSugerido);
      };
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
    const m1 = lerMemoria();
    m1[papel] = adicionarMensagemHistorico(m1[papel], { papel: 'usuario', texto: pergunta });
    estado.config.iaMemoria = m1;
    pintar();
    try {
      const fresco = await montarDossieAtual(cat);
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
        historico: m1[papel].slice(0, -1),
        idsCatalogo: cat.map((e) => e.id),
        catalogoResumo: resumoCat,
      });
      const m2 = lerMemoria();
      m2[papel] = adicionarMensagemHistorico(m2[papel], {
        papel: 'ia',
        texto: resp.resposta,
        aprendizados: resp.aprendizados,
        treinoSugerido: resp.treinoSugerido,
      });
      if (resp.novosFatos?.length) {
        m2.fatos = mesclarFatosMemoria(m2.fatos, resp.novosFatos);
      }
      estado.config.iaMemoria = m2;
      await salvarConfig();
      if (resp.novosFatos?.length) aviso(`Memória atualizada (+${resp.novosFatos.length} fato).`);
    } catch (e) {
      const mErr = lerMemoria();
      mErr[papel] = adicionarMensagemHistorico(mErr[papel], {
        papel: 'ia',
        texto: `Não consegui responder agora: ${e?.message || 'erro desconhecido'}`,
      });
      estado.config.iaMemoria = mErr;
    } finally {
      carregando = false;
      pintar();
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
