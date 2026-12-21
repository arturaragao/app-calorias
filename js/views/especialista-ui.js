// views/especialista-ui.js — Interface unificada de Personal Trainer IA (Treino) e Nutricionista IA (Nutrição)
// com memória longitudinal integrada (treino + dieta + corpo + despensa + fatos duráveis sincronizados no Drive).

import { db } from '../db.js';
import { estado, salvarConfig, pesoAtual } from '../state.js';
import { ic } from '../icones.js';
import { esc, aviso, abrirFolha, fecharFolha } from '../ui.js';
import { motorIA, conversarEspecialista, lerPerfilModelo } from '../ia.js';
import { montarDossieIntegrado, mesclarFatosMemoria, adicionarMensagemHistorico } from '../coach-memoria.js';
import { montarCatalogo } from '../exercicios.js';
import { ordenarSessoes, calcularFadigaSubmusculos } from '../treino.js';

const CHIPS = {
  personal: [
    'O que devo focar no meu próximo treino?',
    'Monte um treino completo com meus equipamentos',
    'Como evoluir minhas cargas sem me lesionar?',
    'Dá para perder gordura localizada na barriga?',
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
  const [diaryRows, waterRows, weightRows, pantryRows, workoutRows, routineRows, pAtual, exames] = await Promise.all([
    db.getAll('diary').catch(() => []),
    db.getAll('water').catch(() => []),
    db.getAll('weights').catch(() => []),
    db.getAll('pantry').catch(() => []),
    db.getAll('workouts').catch(() => []),
    db.getAll('routines').catch(() => []),
    pesoAtual().catch(() => 0),
    db.get('kv', 'exames').catch(() => []),
  ]);
  const cat = catExtra || montarCatalogo(estado.config.treino?.exerciciosCustom);
  const sessoes = ordenarSessoes(workoutRows.map(([, v]) => v).filter(Boolean));
  const rotinas = routineRows.map(([, v]) => v).filter(Boolean);
  const fadiga = calcularFadigaSubmusculos(sessoes, Date.now(), cat);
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
      <input type="text" id="mem-novo" maxlength="160" style="font-size:1rem" placeholder="Ex.: Desconforto no ombro direito no supino reto">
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

export async function renderEspecialista(container, { papel = 'personal', aoIniciarTreino = null, catalogo = null, perguntaInicial = null } = {}) {
  const titulo = papel === 'personal' ? 'Personal IA' : 'Nutricionista IA';
  const sub = papel === 'personal'
    ? 'Lê seus treinos, fadiga, dieta, peso e equipamentos. Foco em hipertrofia, longevidade e técnica.'
    : 'Lê seus últimos 14 dias de dieta, macros, micros, água, despensa e treinos.';
  const [motor, ctx] = await Promise.all([motorIA(), montarDossieAtual(catalogo)]);
  let dossie = ctx.dossie;
  const cat = ctx.cat;
  let carregando = false;

  const rotuloMotor = motor === 'ponte'
    ? 'Ponte Privada (Helium)'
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
            ${papel === 'personal' && m.treinoSugerido?.exercicios?.length && aoIniciarTreino ? `<button type="button" class="hv-btn-azul esp-start-btn" data-esp-treino="${i}">${ic('play', 'p')} Iniciar "${esc(m.treinoSugerido.nome)}" (${m.treinoSugerido.exercicios.length} ex.)</button>` : ''}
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
      const resp = await conversarEspecialista({
        papel,
        pergunta,
        dossie,
        historico: m1[papel].slice(0, -1),
        idsCatalogo: cat.map((e) => e.id),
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
