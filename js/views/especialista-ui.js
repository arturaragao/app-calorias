// views/especialista-ui.js — Interface unificada de Personal Trainer IA (Treino) e Nutricionista IA (Nutrição)
// com seletor de motor igual ao Ler rótulo (ponte Helium → Claude → Gemini API → App Gemini),
// memória isolada por conta (sincronizada no Worker) e exportação em Markdown por área.

import { db } from '../db.js';
import { estado, pesoAtual } from '../state.js';
import { lerSessaoAuth } from '../auth.js';
import { ic } from '../icones.js';
import { esc, aviso, abrirFolha, vibrar } from '../ui.js';
import { fmtData } from '../utils.js';
import {
  conversarEspecialista, lerPonte, parsearRespostaExternaEspecialista,
} from '../ia.js';
import {
  detectarMotoresIA, renderChipsMotorHtml, motorInicialPreferido, salvarEscolhaMotor,
  normalizarModeloParaMotor, ehMotorPonte, rotuloMotor,
} from '../ia-motor.js';
import {
  obterContaId, lerMemoriaConta, salvarMemoriaConta, mesclarFatosMemoria,
  adicionarMensagemHistorico, registrarCombinadoMemoria, exportarDossieMarkdown,
} from '../coach-memoria.js';
import { montarDossieCompletoDoBanco, lerConsultasConta } from '../consulta.js';

const CHIPS = {
  personal: [
    'O que devo focar no meu próximo treino?',
    'Monte um treino completo com meus equipamentos',
    'Como evoluir minhas cargas sem me lesionar?',
    'Meus grupos atrasados e fadiga desta semana',
  ],
  nutricionista: [
    'O que ajustar na minha dieta pelos últimos 7 dias?',
    'Sugira refeições saudáveis com o que tenho em casa',
    'Como melhorar fibras, micronutrientes e longevidade?',
    'Estou comendo proteína suficiente para hipertrofia?',
  ],
};

const contaAtual = () => obterContaId(lerSessaoAuth());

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

function baixarArquivoTexto(nomeArquivo, conteudo) {
  const blob = new Blob([conteudo], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nomeArquivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** Folha para exportar o dossiê + memória da conta em Markdown (1 arquivo por área, para repo privado). */
async function abrirFolhaExportarMarkdown(catExtra = null) {
  const cid = contaAtual();
  const p = abrirFolha('Exportar dossiê e memória (.md)', '<p class="mudo">Montando arquivos Markdown…</p>', { foco: false });
  const ctx = await montarDossieCompletoDoBanco({ db, estado, pesoAtualFn: pesoAtual, catExtra, contaId: cid });
  const arquivos = exportarDossieMarkdown({
    dossie: ctx.dossie,
    memoria: ctx.memoria,
    consultas: ctx.consultas,
  });
  if (!p.isConnected) return;

  const box = document.createElement('div');
  box.className = 'md-exp-body';
  box.innerHTML = `
    <p class="mudo" style="margin-top:0">Um arquivo Markdown por área, pronto para salvar no seu repositório privado no GitHub. Nada é enviado para repositórios públicos.</p>
    <button type="button" class="btn prim bloco" data-md-todos style="margin-bottom:10px">${ic('file-down', 'p')} Baixar todos (${arquivos.length} arquivos .md)</button>
    <div class="tr-grupo md-exp-lista">
      ${arquivos.map((a, i) => `<div class="tr-cel sem-ic" style="gap:8px">
        <div class="tr-cel-txt">
          <b>${esc(a.titulo)}</b>
          <small>${esc(a.arquivo)} · ${Math.max(1, Math.round(a.conteudo.length / 100) / 10)} KB</small>
        </div>
        <div class="md-exp-acoes">
          <button type="button" class="btn peq texto" data-md-copiar="${i}" aria-label="Copiar ${esc(a.titulo)}">${ic('copy', 'p')}</button>
          <button type="button" class="btn peq suave" data-md-baixar="${i}" aria-label="Baixar ${esc(a.arquivo)}">${ic('file-down', 'p')}</button>
        </div>
      </div>`).join('')}
    </div>`;
  p.querySelector('p.mudo')?.remove();
  p.querySelector('h2').insertAdjacentElement('afterend', box);

  box.querySelector('[data-md-todos]').onclick = async () => {
    for (let i = 0; i < arquivos.length; i++) {
      baixarArquivoTexto(arquivos[i].arquivo, arquivos[i].conteudo);
      if (i < arquivos.length - 1) await new Promise((r) => setTimeout(r, 180));
    }
    vibrar(10);
    aviso(`${arquivos.length} arquivos Markdown baixados.`);
  };
  box.querySelectorAll('[data-md-baixar]').forEach((b) => {
    b.onclick = () => {
      const a = arquivos[Number(b.dataset.mdBaixar)];
      if (!a) return;
      baixarArquivoTexto(a.arquivo, a.conteudo);
      aviso(`${a.arquivo} baixado.`);
    };
  });
  box.querySelectorAll('[data-md-copiar]').forEach((b) => {
    b.onclick = async () => {
      const a = arquivos[Number(b.dataset.mdCopiar)];
      if (!a) return;
      try {
        await navigator.clipboard.writeText(a.conteudo);
        aviso(`${a.titulo} copiado.`);
      } catch {
        aviso('Não consegui copiar automaticamente.');
      }
    };
  });
}

async function abrirFolhaMemoria(papelAtual, catExtra, aoAlterar) {
  const cid = contaAtual();
  const p = abrirFolha('Memória da conta', `
    <p class="mudo" style="margin-top:0">Fatos, combinados e conclusões salvos exclusivamente para esta conta e sincronizados pelo Worker.</p>
    <div id="mem-conteudo"></div>
    <form id="mem-form" style="display:flex;gap:8px;margin-top:10px">
      <input type="text" id="mem-novo" maxlength="160" style="font-size:1rem" placeholder="Ex.: Desconforto no ombro direito no supino reto">
      <button type="submit" class="btn prim peq" style="flex:none">Salvar</button>
    </form>
    <button type="button" class="btn suave bloco" id="mem-exp-md" style="margin-top:10px">${ic('file-down', 'p')} Exportar dossiê + memória (.md)</button>`);

  const pintar = async () => {
    const mem = await lerMemoriaConta(db, cid, estado.config);
    const comb = mem[papelAtual]?.combinados || [];
    const outroPapel = papelAtual === 'personal' ? 'nutricionista' : 'personal';
    const combOutro = mem[outroPapel]?.combinados || [];
    const box = p.querySelector('#mem-conteudo');
    if (!box) return;
    box.innerHTML = `
      <div class="tr-sec-h" style="margin:6px 0"><h3>Fatos duráveis (${mem.fatos.length})</h3></div>
      <div class="tr-grupo" style="margin-bottom:10px">
        ${mem.fatos.length
          ? mem.fatos.map((f, i) => `<div class="tr-cel sem-ic" style="gap:8px">
              <span class="tr-cel-txt"><span style="font-size:0.92rem">${esc(f)}</span></span>
              <button type="button" class="ico" data-rem-fato="${i}" aria-label="Esquecer fato">${ic('trash-2', 'p')}</button>
            </div>`).join('')
          : '<div class="tr-vazio">Nenhum fato salvo ainda. A IA aprende durante as conversas ou você pode adicionar abaixo.</div>'}
      </div>
      <div class="tr-sec-h" style="margin:6px 0"><h3>Combinados · ${papelAtual === 'personal' ? 'Personal' : 'Nutricionista'} (${comb.length})</h3></div>
      <div class="tr-grupo" style="margin-bottom:10px">
        ${comb.length
          ? comb.slice().reverse().slice(0, 10).map((c) => `<div class="tr-cel sem-ic" style="gap:8px">
              <span class="tr-cel-txt">
                <span style="font-size:0.9rem">${esc(c.resumo)}</span>
                <small>${esc(c.data ? fmtData(c.data) : '')}${c.origem === 'consulta' ? ' · Consulta' : ''}</small>
              </span>
              <button type="button" class="ico" data-rem-comb="${esc(c.id)}" aria-label="Remover combinado">${ic('trash-2', 'p')}</button>
            </div>`).join('')
          : '<div class="tr-vazio">Os combinados das consultas e conversas aparecerão aqui.</div>'}
      </div>
      ${combOutro.length ? `<p class="mudo" style="margin:4px 0 0;font-size:0.84rem">${outroPapel === 'personal' ? 'Personal' : 'Nutricionista'} também guarda ${combOutro.length} combinado(s) separado(s) nesta conta.</p>` : ''}`;

    box.querySelectorAll('[data-rem-fato]').forEach((b) => {
      b.onclick = async () => {
        const atual = await lerMemoriaConta(db, cid, estado.config);
        atual.fatos.splice(Number(b.dataset.remFato), 1);
        await salvarMemoriaConta(db, cid, atual);
        await pintar();
        aoAlterar?.();
      };
    });
    box.querySelectorAll('[data-rem-comb]').forEach((b) => {
      b.onclick = async () => {
        const atual = await lerMemoriaConta(db, cid, estado.config);
        atual[papelAtual].combinados = (atual[papelAtual].combinados || []).filter((x) => x.id !== b.dataset.remComb);
        await salvarMemoriaConta(db, cid, atual);
        await pintar();
        aoAlterar?.();
      };
    });
  };

  await pintar();
  p.querySelector('#mem-form').onsubmit = async (e) => {
    e.preventDefault();
    const inp = p.querySelector('#mem-novo');
    const txt = inp.value.trim();
    if (!txt) return;
    const atual = await lerMemoriaConta(db, cid, estado.config);
    atual.fatos = mesclarFatosMemoria(atual.fatos, [txt]);
    await salvarMemoriaConta(db, cid, atual);
    inp.value = '';
    await pintar();
    aoAlterar?.();
  };
  p.querySelector('#mem-exp-md').onclick = () => abrirFolhaExportarMarkdown(catExtra);
}

export async function renderEspecialista(container, { papel = 'personal', aoIniciarTreino = null, catalogo = null, perguntaInicial = null } = {}) {
  const cid = contaAtual();
  const titulo = papel === 'personal' ? 'Personal IA' : 'Nutricionista IA';
  const sub = papel === 'personal'
    ? 'Lê seus treinos, volume, progressão, fadiga, corpo, exames e memória desta conta. Foco em hipertrofia, segurança e recuperação.'
    : 'Lê hoje, 7 dias, 4 semanas, tendência de 3 meses, exames, despensa e memória desta conta. Foco em saúde e longevidade primeiro.';

  let estadoMotores = null;
  let verificandoMotores = true;
  let motorSelecionado = motorInicialPreferido();
  let modeloPonte = normalizarModeloParaMotor(motorSelecionado, lerPonte().modelo || 'rapido');
  let usuarioTrocouMotor = false;
  let carregando = false;
  let pendenteManual = null; // { pergunta, promptExterno, avisoFallback }

  const ctxInicial = await montarDossieCompletoDoBanco({ db, estado, pesoAtualFn: pesoAtual, catExtra: catalogo, contaId: cid });
  let dossie = ctxInicial.dossie;
  let memoria = ctxInicial.memoria;
  const cat = ctxInicial.cat;

  const checarMotores = async (forcar = false) => {
    verificandoMotores = true;
    if (container.isConnected) pintar();
    const res = await detectarMotoresIA({ forcar });
    estadoMotores = res;
    verificandoMotores = false;
    if (!usuarioTrocouMotor) {
      motorSelecionado = res.selecionado;
      modeloPonte = normalizarModeloParaMotor(motorSelecionado, lerPonte().modelo || modeloPonte);
    }
    if (container.isConnected) pintar();
  };

  const pintar = () => {
    if (!container.isConnected) return;
    const msgs = memoria[papel]?.historico || [];
    const nComb = (memoria[papel]?.combinados || []).length;

    container.innerHTML = `<div class="esp-wrap">
      <div class="esp-bar">
        <div class="esp-bar-info">
          <b>${ic('sparkles', 'p')} ${titulo}</b>
          <small>${memoria.fatos.length} fatos · ${nComb} combinados · ${ctxInicial.nTreinos} treinos · ${ctxInicial.nDias} dias</small>
        </div>
        <div class="esp-bar-acoes">
          <button type="button" class="hv-pill" data-esp-mem>${ic('notebook-pen', 'p')} Memória</button>
          <button type="button" class="hv-pill" data-esp-md aria-label="Exportar Markdown">${ic('file-down', 'p')} .md</button>
          ${msgs.length ? '<button type="button" class="hv-pill" data-esp-limpar>Limpar</button>' : ''}
        </div>
      </div>

      ${renderChipsMotorHtml({
        estadoMotores,
        motorSelecionado,
        modeloPonte,
        verificando: verificandoMotores,
      })}

      ${pendenteManual ? `<div class="esp-manual-box">
        ${pendenteManual.avisoFallback ? `<p class="nota alerta" style="margin:0 0 8px">${esc(pendenteManual.avisoFallback)}</p>` : ''}
        <p class="mudo" style="margin:0 0 8px">Copie o prompt completo com seu dossiê, abra o app do Gemini e cole a resposta aqui.</p>
        <div class="esp-manual-acoes">
          <button type="button" class="btn peq prim" data-man-copiar>${ic('copy', 'p')} Copiar prompt</button>
          <a class="btn peq suave" href="https://gemini.google.com/app" target="_blank" rel="noopener">Abrir Gemini</a>
          <button type="button" class="btn peq texto" data-man-fechar>Fechar</button>
        </div>
        <label class="campo" style="margin-top:8px"><span>Cole a resposta do Gemini</span>
          <textarea id="esp-man-resp" rows="3" placeholder="Cole o texto ou JSON retornado pelo app Gemini…"></textarea></label>
        <button type="button" class="btn prim bloco" data-man-aplicar>${ic('check', 'p')} Aplicar resposta</button>
      </div>` : ''}

      <div class="esp-chat" id="esp-chat" role="log" aria-live="polite">
        ${!msgs.length ? `<div class="esp-vazio">
          <p class="mudo" style="margin:0 0 10px">${esc(sub)}</p>
          <div class="esp-chips">${(CHIPS[papel] || []).map((c) => `<button type="button" class="esp-chip" data-esp-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>
        </div>` : msgs.map((m, i) => `
          <article class="esp-msg ${m.papel === 'usuario' ? 'usr' : 'ia'}">
            ${m.papel === 'usuario' ? `<p>${esc(m.texto)}</p>` : fmtResposta(m.texto)}
            ${m.papel === 'ia' && m.motorUsado ? `<small class="esp-msg-motor">Respondeu: ${esc(m.motorUsado)}</small>` : ''}
            ${m.aprendizados?.length ? `<details class="esp-learn"><summary>${ic('sparkles', 'p')} Por quê / Para aprender (${m.aprendizados.length})</summary>
              <ul>${m.aprendizados.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>
            </details>` : ''}
            ${papel === 'personal' && m.treinoSugerido?.exercicios?.length && aoIniciarTreino ? `<button type="button" class="hv-btn-azul esp-start-btn" data-esp-treino="${i}">${ic('play', 'p')} Iniciar "${esc(m.treinoSugerido.nome)}" (${m.treinoSugerido.exercicios.length} ex.)</button>` : ''}
          </article>`).join('')}
        ${carregando ? `<article class="esp-msg ia"><p class="mudo">Consultando <b>${esc(rotuloMotor(motorSelecionado, modeloPonte))}</b> com seu dossiê…</p></article>` : ''}
      </div>

      ${msgs.length ? `<div class="esp-chips scroll">${(CHIPS[papel] || []).map((c) => `<button type="button" class="esp-chip" data-esp-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}

      <form class="esp-form" id="esp-form">
        <input type="text" id="esp-inp" maxlength="600" placeholder="${papel === 'personal' ? 'Pergunte ao Personal IA…' : 'Pergunte ao Nutricionista IA…'}" ${carregando ? 'disabled' : ''}>
        <button type="submit" class="btn prim" ${carregando ? 'disabled' : ''}>Enviar</button>
      </form>
    </div>`;

    const chat = container.querySelector('#esp-chat');
    if (chat) chat.scrollTop = chat.scrollHeight;

    container.querySelector('[data-esp-mem]').onclick = () => abrirFolhaMemoria(papel, cat, async () => {
      memoria = await lerMemoriaConta(db, cid, estado.config);
      pintar();
    });
    container.querySelector('[data-esp-md]').onclick = () => abrirFolhaExportarMarkdown(cat);
    const limp = container.querySelector('[data-esp-limpar]');
    if (limp) limp.onclick = async () => {
      memoria = await lerMemoriaConta(db, cid, estado.config);
      memoria[papel].historico = [];
      memoria = await salvarMemoriaConta(db, cid, memoria);
      pintar();
      aviso('Conversa limpa (fatos e combinados da conta preservados).');
    };

    // Chips de motor e modelo
    container.querySelectorAll('[data-ia-motor]').forEach((b) => {
      b.onclick = () => {
        motorSelecionado = b.dataset.iaMotor;
        usuarioTrocouMotor = true;
        if (ehMotorPonte(motorSelecionado)) {
          modeloPonte = normalizarModeloParaMotor(motorSelecionado, modeloPonte);
          salvarEscolhaMotor(motorSelecionado, modeloPonte);
        }
        vibrar(6);
        pintar();
      };
    });
    container.querySelectorAll('[data-ia-modelo]').forEach((b) => {
      b.onclick = () => {
        modeloPonte = normalizarModeloParaMotor(motorSelecionado, b.dataset.iaModelo);
        salvarEscolhaMotor(motorSelecionado, modeloPonte);
        vibrar(6);
        pintar();
      };
    });
    const bRec = container.querySelector('[data-ia-rechecar]');
    if (bRec) bRec.onclick = () => checarMotores(true);

    // Ações do modo manual (App Gemini)
    if (pendenteManual) {
      const bCop = container.querySelector('[data-man-copiar]');
      if (bCop) bCop.onclick = async () => {
        try {
          await navigator.clipboard.writeText(pendenteManual.promptExterno);
          aviso('Prompt copiado! Cole no app Gemini.');
        } catch {
          aviso('Não consegui copiar automaticamente.');
        }
      };
      const bFec = container.querySelector('[data-man-fechar]');
      if (bFec) bFec.onclick = () => { pendenteManual = null; pintar(); };
      const bApl = container.querySelector('[data-man-aplicar]');
      if (bApl) bApl.onclick = async () => {
        const ta = container.querySelector('#esp-man-resp');
        let txt = ta?.value?.trim() || '';
        if (!txt && navigator.clipboard?.readText) {
          try { txt = (await navigator.clipboard.readText()).trim(); if (ta) ta.value = txt; } catch {}
        }
        try {
          const parsed = parsearRespostaExternaEspecialista(txt);
          await salvarRespostaIA(parsed, 'Gemini do app');
          pendenteManual = null;
          pintar();
        } catch (err) {
          aviso(err?.message || 'Cole a resposta do Gemini primeiro.');
        }
      };
    }

    container.querySelectorAll('[data-esp-chip]').forEach((b) => {
      b.onclick = () => enviar(b.dataset.espChip);
    });
    container.querySelectorAll('[data-esp-treino]').forEach((b) => {
      b.onclick = () => {
        const msg = (memoria[papel]?.historico || [])[Number(b.dataset.espTreino)];
        if (msg?.treinoSugerido && aoIniciarTreino) aoIniciarTreino(msg.treinoSugerido);
      };
    });
    container.querySelector('#esp-form').onsubmit = (e) => {
      e.preventDefault();
      const val = container.querySelector('#esp-inp').value.trim();
      if (val) enviar(val);
    };
  };

  const salvarRespostaIA = async (resp, rotuloMotorResp) => {
    let mAtual = await lerMemoriaConta(db, cid, estado.config);
    mAtual[papel].historico = adicionarMensagemHistorico(mAtual[papel].historico, {
      papel: 'ia',
      texto: resp.resposta,
      aprendizados: resp.aprendizados,
      treinoSugerido: resp.treinoSugerido,
      motorUsado: rotuloMotorResp || '',
    });
    if (resp.novosFatos?.length) {
      mAtual.fatos = mesclarFatosMemoria(mAtual.fatos, resp.novosFatos);
    }
    if (resp.combinado) {
      mAtual = registrarCombinadoMemoria(mAtual, papel, {
        resumo: resp.combinado,
        origem: 'chat',
        motor: resp.motorUsado || 'gemini-app',
      });
    }
    memoria = await salvarMemoriaConta(db, cid, mAtual);
    if (resp.novosFatos?.length) aviso(`Memória atualizada (+${resp.novosFatos.length} fato).`);
  };

  const enviar = async (pergunta) => {
    if (carregando || !pergunta) return;
    if (verificandoMotores) {
      await checarMotores(false);
    }
    carregando = true;
    pendenteManual = null;
    memoria = await lerMemoriaConta(db, cid, estado.config);
    memoria[papel].historico = adicionarMensagemHistorico(memoria[papel].historico, { papel: 'usuario', texto: pergunta });
    memoria = await salvarMemoriaConta(db, cid, memoria);
    pintar();

    try {
      const [consultas, fresco] = await Promise.all([
        lerConsultasConta(db, cid),
        montarDossieCompletoDoBanco({ db, estado, pesoAtualFn: pesoAtual, catExtra: cat, contaId: cid }),
      ]);
      dossie = fresco.dossie;
      const resp = await conversarEspecialista({
        papel,
        pergunta,
        dossie,
        historico: memoria[papel].historico.slice(0, -1),
        idsCatalogo: cat.map((e) => e.id),
        motorEscolhido: motorSelecionado,
        modeloPonte,
        disponibilidade: estadoMotores,
        permitirManual: true,
      });

      if (resp.manual) {
        pendenteManual = {
          pergunta,
          promptExterno: resp.promptExterno,
          avisoFallback: resp.avisoFallback || '',
        };
        if (resp.avisoFallback) aviso(resp.avisoFallback, { ms: 6000 });
      } else {
        await salvarRespostaIA(resp, resp.rotuloUsado || rotuloMotor(resp.motorUsado, modeloPonte));
        if (resp.fallback && resp.avisoFallback) {
          aviso(resp.avisoFallback, { ms: 6000 });
        }
      }
      void consultas;
    } catch (e) {
      const mErr = await lerMemoriaConta(db, cid, estado.config);
      mErr[papel].historico = adicionarMensagemHistorico(mErr[papel].historico, {
        papel: 'ia',
        texto: `Não consegui responder agora: ${e?.message || 'erro desconhecido'}`,
      });
      memoria = await salvarMemoriaConta(db, cid, mErr);
    } finally {
      carregando = false;
      pintar();
    }
  };

  pintar();
  const promProbe = checarMotores(true);

  if (perguntaInicial && String(perguntaInicial).trim()) {
    const q = String(perguntaInicial).trim();
    promProbe.then(() => {
      if (container.isConnected) enviar(q);
    });
  }
}
