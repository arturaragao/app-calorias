// views/config.js — configurações: perfil, metas, tema, refeições e sobre.

import { estado, salvarConfig, pesoAtual } from '../state.js';
import { ic } from '../icones.js';
import { cardAtalhos, ligarAtalhos } from './atalhos-ui.js';
import { topo, esc, $, $$, seg, aviso, ICONES, abrirFolha, fecharFolha, entregarArquivo, confirmar, ESCALAS_FONTE, aplicarEscalaFonte, blocoRetratil, lerSecoesAbertas, definirSecaoAberta } from '../ui.js';
import { csvItens, csvTotais } from '../exportar.js';
import { db } from '../db.js';
import { metaDoDia } from '../goals.js';
import { diaTeveTreino, DIST_PADRAO, distribuicaoRefeicoes } from '../diary.js';
import { aplicarTema } from '../app.js';
import { uid, chaveData, fmtNum, fmtKcal, lerNumero, fmtData } from '../utils.js';
import { exportar, apagarTudo } from '../backup.js';
import { cartaoDrive, ligarCartaoDrive, confirmarEImportar } from './drive-ui.js';
import { estadoDrive, statusSync, horaUltimoSync, clientId } from '../drive.js';
import { lerSessaoAuth } from '../auth.js';
import { cartaoSync, ligarCartaoSync } from './sync-ui.js';
import { lerChave, lerChaves, salvarChave, chaveValida, rotuloCota, lerPonte, salvarPonte, testarPonte, lerPerfilModelo, salvarPerfilModelo } from '../ia.js';
import { lerWorkerUrl, salvarWorkerUrl, testarWorker, lerSessaoWorker } from '../worker-cli.js';
import { limiteDiario, definirLimite, LIMITE_PADRAO } from '../ia-cota.js';
import { localDisponivel } from '../ia-local.js';
import { abrirTour } from './tour.js';

const escalaAtual = () => { try { return Number(localStorage.getItem('escalaFonte')) || 1; } catch { return 1; } };
const rotuloEscala = () => `${Math.round(escalaAtual() * 100)}%`;
const vibrarLigado = () => { try { return localStorage.getItem('vibrar') !== 'nao'; } catch { return true; } };
import { kvGet } from '../db.js';
import { VERSAO_APP } from '../versao.js';
import { CORES_PADRAO, NOMES_CORES, PALETAS, aplicarCores } from '../cores.js';
import { NOME_TELA } from '../layout.js';
import { MODALIDADES_TREINO, METAS_VOLUME_PRESETS } from '../exercicios.js';

const cores = () => estado.config.cores || {};
async function salvarCores(c) {
  estado.config.cores = c;
  aplicarCores(c);
  aplicarTema(estado.config.tema);       // barra de status acompanha o novo fundo
  await salvarConfig();
}

function resumoTreino() {
  const tr = estado.config.treino || {};
  const mod = MODALIDADES_TREINO[tr.modalidade || 'academia_casa']?.nome || 'Academia de casa';
  const c = tr.cicloPadraoS ?? 180;
  const ciclo = c ? `ciclo ${Math.floor(c / 60)}:${String(c % 60).padStart(2, '0')}` : 'ciclo desligado';
  return `${mod} · ${ciclo}`;
}

function resumoAparencia() {
  const nomes = { sistema: 'Sistema', escuro: 'Escuro', claro: 'Claro' };
  return `${nomes[estado.config.tema] || 'Sistema'} · ${rotuloEscala()}`;
}

function resumoRefeicoes() {
  const n = estado.config.refeicoes.length;
  return `${n} ${n === 1 ? 'refeição' : 'refeições'}`;
}

function resumoDist() {
  const refs = estado.config.refeicoes;
  const bruto = estado.config.distRef || {};
  const vals = refs.map((r) => bruto[r.id] != null ? bruto[r.id] : (DIST_PADRAO[r.id] ?? 0)).filter((v) => v > 0);
  return vals.length ? `${vals.map((v) => fmtNum(v)).join(' / ')}%` : 'Padrão';
}

function resumoDrive() {
  if (!clientId()) return 'Não configurado';
  const st = estadoDrive();
  const sess = lerSessaoAuth();
  if (!st.conectado) return sess ? `${sess.nome} · sem backup` : 'Não conectado';
  const ss = statusSync();
  const h = horaUltimoSync();
  if (ss === 'ok') return h ? `Sincronizado · ${h}` : 'Sincronizado';
  if (ss === 'pendente') return 'Pendente';
  if (ss === 'offline') return 'Sem conexão';
  return 'Conectado';
}

function resumoPonte() {
  const p = lerPonte();
  if (!p.url) return 'Desativada';
  return p.modo === 'ponte' ? 'Só ponte' : p.modo === 'gemini' ? 'Só Gemini' : 'Automática';
}

function resumoWorker() {
  return lerWorkerUrl() ? 'Ativo' : 'Desativado';
}

function resumoIa() {
  if (lerWorkerUrl()) return 'Gemini via Worker';
  const p = lerPonte();
  if (p.url && p.modo === 'ponte') return 'Ponte privada (PC)';
  if (lerChave()) return 'Gemini (chave local)';
  if (p.url) return 'Ponte privada (PC)';
  return 'Não configurada';
}

function resumoAjuda() {
  return vibrarLigado() ? 'Vibração ativa · tour' : 'Vibração desligada · tour';
}

function setResumo(tela, id, txt) {
  const el = $(`#${id}`, tela);
  if (el) el.textContent = txt;
}

export async function render(tela) {
  topo('<h1 class="esq">Configurações</h1>');
  const p = estado.perfil;
  const tr = estado.config.treino || {};
  const abertos = lerSecoesAbertas();
  const item = (href, ico, tit, sub) => `<a href="${href}"><span class="ref-ico" aria-hidden="true">${ico}</span><span>${tit}<small>${sub}</small></span></a>`;
  const I = {
    perfil: ic('user-round'),
    metas: ic('target'),
    meus: ic('notebook-tabs'),
    rec: ic('chef-hat'),
    csv: ic('file-down'),
  };
  tela.innerHTML = `
    <div class="card config-lista" style="padding:4px 16px">
      ${item('#perfil', I.perfil, 'Perfil', `${p.sexo === 'F' ? 'Mulher' : 'Homem'} · ${fmtNum(p.peso)} kg · ${fmtNum(p.altura)} cm`)}
      ${item('#metas', I.metas, 'Metas de dieta', `${fmtKcal(estado.metas.base.kcal)} kcal · ${estado.metas.modo === 'semana' ? 'por dia da semana' : 'todos os dias iguais'}`)}
      <div class="linha-chave" style="padding:10px 0;border-top:1px solid var(--borda)">
        <span>Dia do check-in semanal<small>Mostra o cartão no Diário a partir desse dia</small></span>
        <select name="ck-dia" style="width:auto;min-height:44px">
          ${[['0', 'Segunda'], ['1', 'Terça'], ['2', 'Quarta'], ['3', 'Quinta'], ['4', 'Sexta'], ['5', 'Sábado'], ['6', 'Domingo']].map(([v, r]) => `<option value="${v}" ${String(estado.config.checkinDia ?? 0) === v ? 'selected' : ''}>${r}</option>`).join('')}
        </select>
      </div>
    </div>
    <p class="secao">Alimentos</p>
    <div class="card config-lista" style="padding:4px 16px">
      ${item('#adicionar?aba=meus', I.meus, 'Meus alimentos', 'Rótulos, suplementos e produtos lidos')}
      ${item('#adicionar?aba=receitas', I.rec, 'Receitas', 'Preparos por porção ou por grama')}
      ${item('#importar', I.csv, 'Importar CSV', 'Vários alimentos de uma vez')}
    </div>
    <p class="secao">Preferências</p>
    ${blocoRetratil({
      id: 'cfg-treino',
      chave: 'treino',
      icone: ic('dumbbell'),
      titulo: 'Treino',
      resumo: resumoTreino(),
      idResumo: 'cfg-sum-treino',
      aberto: !!abertos.treino,
      corpo: `<label class="campo"><span>Modalidade</span><select name="tr-modalidade">
        ${Object.values(MODALIDADES_TREINO).map((m) => `<option value="${m.id}" ${(tr.modalidade || 'academia_casa') === m.id ? 'selected' : ''}>${esc(m.nome)}</option>`).join('')}
      </select></label>
      <div class="grade2">
        <label class="campo"><span>Ciclo por série</span><select name="tr-ciclo">
          ${[[180, '3:00 min (padrão)'], [120, '2:00 min'], [90, '1:30 min'], [60, '1:00 min'], [0, 'Desligado']].map(([v, r]) => `<option value="${v}" ${(tr.cicloPadraoS ?? 180) === v ? 'selected' : ''}>${r}</option>`).join('')}
        </select></label>
        <label class="campo"><span>Barra olímpica (kg)</span><input type="text" inputmode="decimal" name="tr-barra" value="${fmtNum(tr.barraKg ?? 20)}"></label>
      </div>
      <label class="campo" style="margin-bottom:10px"><span>Meta semanal de volume</span><select name="tr-preset-vol">
        ${Object.values(METAS_VOLUME_PRESETS).map((pr) => `<option value="${pr.id}" ${(tr.presetVolume || 'superior') === pr.id ? 'selected' : ''}>${esc(pr.nome)}</option>`).join('')}
      </select></label>
      <div class="linha-chave" style="border-top:1px solid var(--borda);padding-top:10px">
        <span>Avisar treino esquecido<small id="tr-notif-st">${typeof Notification === 'undefined' ? 'Não suportado neste navegador' : Notification.permission === 'granted' ? 'Ativado neste aparelho' : Notification.permission === 'denied' ? 'Bloqueado nas configurações do navegador' : 'Notifica após 30 min sem atividade'}</small></span>
        <button type="button" class="btn peq suave" data-notif-treino ${typeof Notification === 'undefined' || Notification.permission === 'denied' ? 'disabled' : ''}>${typeof Notification !== 'undefined' && Notification.permission === 'granted' ? 'Ativado' : 'Avisar'}</button>
      </div>
      <a class="btn peq suave bloco" href="#treino" style="margin-top:10px">Abrir Treino</a>`,
    })}
    ${blocoRetratil({
      id: 'cfg-aparencia',
      chave: 'aparencia',
      icone: ic('sliders-horizontal'),
      titulo: 'Aparência',
      resumo: resumoAparencia(),
      idResumo: 'cfg-sum-aparencia',
      aberto: !!abertos.aparencia,
      corpo: `${seg('tema', [['sistema', 'Sistema'], ['escuro', 'Escuro'], ['claro', 'Claro']], estado.config.tema)}
      <div class="linha-chave"><span>Tamanho do texto<small>Vale para todo o app, neste aparelho</small></span>
        <div class="passo-fonte"><button type="button" class="ico" data-fonte="-1" aria-label="Diminuir texto">${ic('a-arrow-down')}</button>
        <b class="num" id="fonte-val">${rotuloEscala()}</b>
        <button type="button" class="ico" data-fonte="1" aria-label="Aumentar texto">${ic('a-arrow-up')}</button></div></div>
      <h2 style="margin:4px 0 8px">Cor principal</h2>
      <div class="paletas">${PALETAS.map(([n, c]) => `<button type="button" data-paleta="${c}" aria-label="${n}" title="${n}"
        aria-pressed="${(cores().acento || CORES_PADRAO.acento).toLowerCase() === c}" style="--c:${c}"></button>`).join('')}</div>
      ${blocoRetratil({
        chave: 'cores',
        icone: ic('chart-pie', 'p'),
        titulo: 'Cores avançadas',
        resumo: 'Macros e tema',
        inner: true,
        aberto: !!abertos.cores,
        corpo: `<p class="mudo" style="margin:0 0 6px">Cada macronutriente aparece sempre na mesma cor (diário, detalhes, gráficos).</p>
        <div class="cores-lista">${Object.entries(NOMES_CORES).map(([k, n]) => `<label class="cor-linha"><span><i style="background:var(--${k === 'acento' ? 'acento' : k})"></i>${n}</span>
          <input type="color" data-cor="${k}" value="${cores()[k] || CORES_PADRAO[k]}" aria-label="Cor de ${n}"></label>`).join('')}</div>
        <button class="btn peq suave" data-cores-padrao style="margin-top:10px">Restaurar cores padrão</button>`,
      })}`,
    })}
    ${blocoRetratil({
      chave: 'organizar',
      icone: ic('arrow-up-down'),
      titulo: 'Organizar telas',
      resumo: 'Diário, Adicionar e Corpo',
      aberto: !!abertos.organizar,
      corpo: `<div class="config-lista" style="padding:0">
        ${Object.entries(NOME_TELA).map(([id, n]) => `<a role="button" tabindex="0" data-organizar="${id}"><span class="ref-ico" aria-hidden="true">${ic('arrow-up-down')}</span><span>${n}<small>Ordem dos blocos e o que aparece</small></span></a>`).join('')}
      </div>`,
    })}
    ${blocoRetratil({
      id: 'cfg-refeicoes',
      chave: 'refeicoes',
      icone: ic('utensils'),
      titulo: 'Refeições',
      resumo: resumoRefeicoes(),
      idResumo: 'cfg-sum-refeicoes',
      aberto: !!abertos.refeicoes,
      corpo: `<div class="card-tit"><span class="mudo">Renomear, reordenar ou remover</span><button class="btn peq suave" data-nova>+ Nova</button></div>
      <ul class="lista" id="refs"></ul>
      <p class="mudo" style="margin-bottom:0">Itens já lançados em dias anteriores são mantidos.</p>`,
    })}
    ${blocoRetratil({
      id: 'cfg-dist',
      chave: 'dist',
      icone: ic('chart-pie'),
      titulo: 'Distribuição por refeição',
      resumo: resumoDist(),
      idResumo: 'cfg-sum-dist',
      aberto: !!abertos.dist,
      corpo: `<div class="card-tit" style="margin-bottom:6px"><span class="mudo">Calibra o Chef e o Diário (%)</span><button type="button" class="btn peq suave" data-dist-padrao>Padrão</button></div>
      <div id="dist-inputs"></div>
      <p class="mudo num" id="dist-soma" style="margin:8px 0 0"></p>`,
    })}
    <p class="secao">Dados e sincronização</p>
    ${blocoRetratil({
      id: 'cfg-det-sync',
      chave: 'sync',
      icone: ic('rotate-ccw'),
      titulo: 'Sincronização',
      resumo: 'Carregando…',
      idResumo: 'cfg-sum-sync',
      aberto: !!abertos.sync,
      oculto: true,
      corpo: cartaoSync(),
    })}
    ${blocoRetratil({
      id: 'cfg-det-drive',
      chave: 'drive',
      icone: ic('cloud-upload'),
      titulo: 'Conta Google e backup',
      resumo: resumoDrive(),
      idResumo: 'cfg-sum-drive',
      aberto: !!abertos.drive,
      corpo: cartaoDrive(),
    })}
    ${blocoRetratil({
      id: 'ia',
      chave: 'ia',
      icone: ic('sparkles'),
      titulo: 'IA',
      resumo: resumoIa(),
      idResumo: 'cfg-sum-ia',
      aberto: !!abertos.ia,
      corpo: `${lerWorkerUrl()
        ? `<p class="mudo" style="margin-top:0">Foto, texto, rótulo, cardápio e assistentes já funcionam pelo <b>servidor compartilhado</b> (celular e computador), sem precisar cadastrar chave em cada aparelho.</p>`
        : `<p class="mudo" style="margin-top:0">Foto, texto, rótulo, cardápio e assistentes. Usa a cota gratuita da API do Gemini com a sua chave (crie em <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> e <b>não ative faturamento</b>).</p>`}
      <p id="ia-status" style="margin:8px 0 10px;font-weight:500"></p>
      <label class="campo" style="margin-top:4px"><span>Perfil do modelo Gemini</span>
        <select name="ia-perfil-modelo">
          <option value="equilibrado" ${lerPerfilModelo() === 'equilibrado' ? 'selected' : ''}>Equilibrado (Gemini 2.5 Flash — melhor raciocínio)</option>
          <option value="rapido" ${lerPerfilModelo() === 'rapido' ? 'selected' : ''}>Rápido e econômico (Gemini 2.5 Flash-Lite — mais cota diária)</option>
        </select></label>
      <label class="campo"><span>Limite diário de chamadas ao Gemini (do app; padrão ${LIMITE_PADRAO})</span>
        <input type="text" inputmode="numeric" name="ia-limite" value="${limiteDiario()}" style="max-width:120px"></label>
      <p class="mudo" style="margin:0 0 8px;font-size:.76rem">O Google não informa a cota restante; este limite do app evita esbarrar nela.</p>
      <details class="cfg-det" style="margin:6px 0" ${!lerWorkerUrl() || lerChaves().length ? 'open' : ''}>
        <summary style="cursor:pointer;font-size:.86rem;color:var(--txt2);padding:8px 0">Chave própria neste aparelho (opcional)</summary>
        <form id="f-ia" class="campo" style="margin:6px 0 4px">
          <textarea name="chave" rows="2" placeholder="${lerChaves().length ? `${lerChaves().length} chave(s) salva(s) — cole outra(s) para trocar` : 'Cole 1 a 3 chaves (AIza…), separadas por vírgula ou quebra de linha'}" autocomplete="off" style="font-family:ui-monospace,monospace;font-size:.82rem"></textarea>
          <div class="linha" style="margin-top:6px"><button class="btn prim">Salvar chave(s)</button>${lerChaves().length ? '<button type="button" class="btn peq suave" data-ia-remover>Remover todas</button>' : ''}</div>
        </form>
        <p class="mudo" style="margin:2px 0 6px;font-size:.76rem">Só é necessário se quiser usar chaves extras só neste aparelho (crie em <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> e não ative faturamento).</p>
      </details>
      ${blocoRetratil({
        chave: 'ponte',
        icone: ic('globe', 'p'),
        titulo: 'Ponte privada',
        resumo: resumoPonte(),
        idResumo: 'cfg-sum-ponte',
        inner: true,
        aberto: !!abertos.ponte,
        corpo: `<p class="mudo" style="margin:0 0 8px">Opcional: usa suas cotas locais do Antigravity (padrão <b>Helium</b>, rápido) ou do Claude Code pelo seu computador, com a memória atualizada do app — ideal para fotos privadas e revisões completas. Rode <code>scripts/ponte-ia.mjs</code> no PC.</p>
        <form id="f-ponte" novalidate>
          <label class="campo"><span>Endereço da ponte (use HTTPS via <code>tailscale serve</code>)</span><input type="url" name="ponteUrl" value="${esc(lerPonte().url)}" placeholder="https://sua-maquina.sua-tailnet.ts.net" autocomplete="off"></label>
          <label class="campo"><span>Token</span><input type="password" name="ponteToken" value="${esc(lerPonte().token)}" placeholder="Token definido em PONTE_TOKEN" autocomplete="off"></label>
          <label class="campo"><span>Modo de uso</span><select name="ponteModo">
            <option value="auto" ${lerPonte().modo === 'auto' ? 'selected' : ''}>Automático (usa Tailscale quando conectado, senão servidor)</option>
            <option value="ponte" ${lerPonte().modo === 'ponte' ? 'selected' : ''}>Só Ponte Privada</option>
            <option value="gemini" ${lerPonte().modo === 'gemini' ? 'selected' : ''}>Só servidor Gemini</option>
          </select></label>
          <div class="grade2">
            <label class="campo"><span>Motor padrão da ponte</span><select name="ponteMotor">
              <option value="agy" ${lerPonte().motor === 'agy' ? 'selected' : ''}>Antigravity (padrão)</option>
              <option value="claude" ${lerPonte().motor === 'claude' ? 'selected' : ''}>Claude Code</option>
              <option value="auto" ${lerPonte().motor === 'auto' ? 'selected' : ''}>Automático (Antigravity → Claude)</option>
            </select></label>
            <label class="campo"><span>Perfil padrão</span><select name="ponteModelo">
              <option value="rapido" ${lerPonte().modelo === 'rapido' ? 'selected' : ''}>Rápido (Helium / Haiku)</option>
              <option value="equilibrado" ${lerPonte().modelo === 'equilibrado' ? 'selected' : ''}>Equilibrado</option>
              <option value="analitico" ${lerPonte().modelo === 'analitico' ? 'selected' : ''}>Mais analítico (Neon / Sonnet)</option>
            </select></label>
          </div>
          <div class="grade2"><button class="btn prim">Salvar ponte</button><button type="button" class="btn suave" data-testar-ponte>Testar conexão</button></div>
        </form>
        <p class="mudo" id="ponte-status" style="margin:8px 0 0"></p>`,
      })}
      ${blocoRetratil({
        chave: 'worker',
        icone: ic('zap', 'p'),
        titulo: 'Servidor Cloudflare',
        resumo: resumoWorker(),
        idResumo: 'cfg-sum-worker',
        inner: true,
        aberto: !!abertos.worker,
        corpo: `<p class="mudo" style="margin:0 0 8px">Opcional: cole o endereço do Worker <code>dieta-api</code> para compartilhar <b>uma única chave do Gemini</b> entre você e a Juliana (sem precisar do PC ligado) e renovar o Google Drive automaticamente.</p>
        <form id="f-worker" novalidate>
          <label class="campo"><span>Endereço do Worker</span><input type="url" name="workerUrl" value="${esc(lerWorkerUrl())}" placeholder="https://dieta-api.seu-usuario.workers.dev" autocomplete="off"></label>
          <div class="grade2"><button class="btn prim">Salvar Worker</button><button type="button" class="btn suave" data-testar-worker>Testar Worker</button></div>
        </form>
        <p class="mudo" id="worker-status" style="margin:8px 0 0"></p>`,
      })}`,
    })}
    ${blocoRetratil({
      id: 'backup',
      chave: 'bkArq',
      icone: ic('save'),
      titulo: 'Backup em arquivo',
      resumo: 'Exportar ou importar JSON',
      idResumo: 'cfg-sum-bk-arq',
      aberto: !!abertos.bkArq,
      corpo: `<p class="mudo" id="bk-info" style="margin-top:0"></p>
      <label class="linha" style="margin-bottom:8px"><input type="checkbox" id="bk-fotos" style="flex:0;width:22px;height:22px"><span>Incluir fotos (arquivo maior)</span></label>
      <div class="grade2"><button class="btn prim" data-exportar>Exportar backup</button>
        <label class="btn">Importar backup<input type="file" accept=".json,application/json" id="bk-arq" hidden></label></div>
      <p class="mudo" style="margin-bottom:0">Guarde o arquivo fora do celular (Drive, e-mail para você). Importar substitui os dados atuais.</p>`,
    })}
    ${blocoRetratil({
      id: 'c-copias',
      chave: 'copias',
      icone: ic('history'),
      titulo: 'Cópias automáticas',
      resumo: 'Últimas 7 neste aparelho',
      idResumo: 'cfg-sum-copias',
      aberto: !!abertos.copias,
      corpo: `<p class="mudo" style="margin-top:0">Uma por dia, ao abrir o app (as últimas 7, sem fotos). Servem para voltar atrás se algo der errado; não substituem o backup fora do celular.</p>
      <ul class="lista" id="copias"><li class="mudo" style="padding:8px 0">…</li></ul>`,
    })}
    ${blocoRetratil({
      chave: 'csv',
      icone: ic('file-down'),
      titulo: 'Exportar planilha',
      resumo: 'CSV para Excel ou Planilhas',
      aberto: !!abertos.csv,
      corpo: `<p class="mudo" style="margin-top:0">Arquivo CSV que abre no Excel ou no Planilhas Google (separador “;”, vírgula decimal).</p>
      <div class="grade2"><button class="btn" data-csv="itens">Item por item</button><button class="btn" data-csv="totais">Totais por dia</button></div>`,
    })}
    ${blocoRetratil({
      chave: 'arm',
      icone: ic('layers'),
      titulo: 'Armazenamento',
      resumo: `Versão ${VERSAO_APP}`,
      idResumo: 'cfg-sum-arm',
      aberto: !!abertos.arm,
      corpo: `<p class="mudo" id="arm" style="margin-top:0">…</p>
      <button class="btn bloco" data-medir-arm style="margin-bottom:8px">Ver o que ocupa espaço</button><div id="arm-det"></div>
      <button class="btn perigo bloco" data-apagar-tudo>Apagar todos os dados</button>`,
    })}
    <p class="secao">Sistema</p>
    ${cardAtalhos(!!abertos.atalhos)}
    ${blocoRetratil({
      chave: 'ajuda',
      icone: ic('lightbulb'),
      titulo: 'Toque e ajuda',
      resumo: resumoAjuda(),
      idResumo: 'cfg-sum-ajuda',
      aberto: !!abertos.ajuda,
      corpo: `<label class="linha-chave"><span>Vibração leve<small>Ao lançar, apagar e trocar de dia</small></span><span class="chave"><input type="checkbox" id="vibrar" ${vibrarLigado() ? 'checked' : ''}><i></i></span></label>
      <button class="btn bloco suave" data-tour style="margin-top:10px">Rever o tour do app</button>`,
    })}
    ${blocoRetratil({
      chave: 'sobre',
      icone: ic('file-text'),
      titulo: 'Sobre',
      resumo: `Versão ${VERSAO_APP} · TACO e TBCA`,
      aberto: !!abertos.sobre,
      corpo: `<p class="mudo" style="margin-top:0">Base de alimentos: <b>Tabela Brasileira de Composição de Alimentos (TACO), 4ª edição revisada e ampliada</b>,
      NEPA/UNICAMP, Campinas, 2011, e <b>Tabela Brasileira de Composição de Alimentos (TBCA)</b>, versão completa,
      Universidade de São Paulo (USP) / Food Research Center (FoRC), www.fcf.usp.br/tbca. Valores por 100 g de parte comestível. “Tr” (traço) conta como 0; valores ausentes na tabela
      ficam em branco e marcados como “dados parciais”.</p>
      <p class="mudo">Produtos industrializados: <b>Open Food Facts</b> (openfoodfacts.org), base colaborativa sob licença
      Open Database License (ODbL). Confira sempre com o rótulo.</p>
      <p class="mudo"><b>Licenças</b>: tabelas TACO (NEPA/UNICAMP) e TBCA (USP/FoRC), uso com citação da fonte · dados do Open Food Facts (ODbL; produtos salvos continuam sob ODbL) · ícones <b>Lucide</b> (lucide.dev, licença ISC) · fonte nativa do sistema (o app não distribui fontes). Tudo feito para uso pessoal, sem anúncios e sem coleta de dados.</p>
      <p class="mudo" style="margin-bottom:0">Porções caseiras são aproximadas e editáveis. TMB por Mifflin-St Jeor (Am J Clin Nutr 1990;51:241-7).
      Os dados ficam só neste aparelho (e no seu Google Drive, se conectar). Na estimativa por foto, a imagem vai ao Gemini (Google);
      na cota gratuita o Google pode usá-la para melhorar seus produtos.</p>`,
    })}`;
  let iaStatusCarregado = false;
  let copiasCarregadas = false;
  const carregarStatusIA = () => {
    if (iaStatusCarregado) return;
    iaStatusCarregado = true;
    Promise.all([
      localDisponivel(),
      rotuloCota(),
      lerWorkerUrl() ? testarWorker().catch(() => null) : Promise.resolve(null),
    ]).then(([local, cota, wk]) => {
      const el = $('#ia-status', tela);
      if (!el) return;
      const prefixo = local ? 'IA do Chrome ativa neste aparelho. ' : '';
      const cotaLimpa = cota.replace(/^IA do Chrome.*$/, '').trim();
      const nLocais = lerChaves().length;
      const pUrl = lerPonte().url;
      let detalhe;
      if (wk?.ia && lerSessaoWorker()) {
        const rotChaves = wk.iaChaves > 1 ? `${wk.iaChaves} chaves Gemini em rodízio` : '1 chave Gemini';
        detalhe = `IA pronta pelo servidor (${rotChaves}).${cotaLimpa ? ' ' + cotaLimpa : ''}`;
      } else if (wk?.ia) {
        const rotChaves = wk.iaChaves > 1 ? `${wk.iaChaves} chaves Gemini` : '1 chave Gemini';
        detalhe = `Servidor ativo (${rotChaves}) — entre na sua conta Google no topo para usar.`;
      } else if (nLocais) {
        detalhe = `${nLocais} chave(s) local(is).${cotaLimpa ? ' ' + cotaLimpa : ''}`;
      } else if (pUrl) {
        detalhe = 'Ponte privada configurada.';
      } else {
        detalhe = 'Nenhuma IA configurada.';
      }
      el.textContent = prefixo + detalhe;
    }).catch(() => {});
  };
  const carregarCopias = () => {
    if (copiasCarregadas) return;
    copiasCarregadas = true;
    desenharCopias(tela);
  };

  $$('details[data-cfg-det]', tela).forEach((d) => {
    d.ontoggle = () => {
      definirSecaoAberta(d.dataset.cfgDet, d.open);
      if (d.open && d.dataset.cfgDet === 'ia') carregarStatusIA();
      if (d.open && d.dataset.cfgDet === 'backup') carregarCopias();
    };
    if (d.open && d.dataset.cfgDet === 'ia') carregarStatusIA();
    if (d.open && d.dataset.cfgDet === 'backup') carregarCopias();
  });
  desenharRefs(tela);
  ligarAtalhos($('#c-atalhos', tela));
  infoBackup(tela);

  $('#bk-arq', tela).onchange = async (e) => {
    const arq = e.target.files[0];
    e.target.value = '';
    if (!arq) return;
    let obj;
    try { obj = JSON.parse(await arq.text()); } catch { return aviso('Arquivo não é um JSON válido.'); }
    await confirmarEImportar(obj);
  };
  ligarCartaoSync(tela);
  const syncCard = $('#sync-rec', tela);
  const syncDet = $('#cfg-det-sync', tela);
  if (syncCard && syncDet && !syncCard.hidden) {
    syncDet.hidden = false;
    setResumo(tela, 'cfg-sum-sync', $('#sync-rec-estado', tela)?.textContent || 'Ativa');
  }
  ligarCartaoDrive(tela, () => { infoBackup(tela); setResumo(tela, 'cfg-sum-drive', resumoDrive()); });
  $('#drive', tela)?.addEventListener('click', () => setTimeout(() => setResumo(tela, 'cfg-sum-drive', resumoDrive()), 0));
  $('#drive', tela)?.addEventListener('submit', () => setTimeout(() => setResumo(tela, 'cfg-sum-drive', resumoDrive()), 0));
  $('#f-ia', tela).onsubmit = (e) => {
    e.preventDefault();
    const bruto = e.target.chave.value.trim();
    const partes = bruto.split(/[,;\r\n]+/).map((s) => s.trim()).filter(Boolean);
    const validas = [...new Set(partes.filter(chaveValida))];
    const invalidas = partes.filter((s) => !chaveValida(s)).length;
    if (!validas.length) return aviso('Isso não parece uma chave do Gemini: copie de novo em aistudio.google.com/apikey.');
    salvarChave(validas.join('\n'));
    const extra = invalidas ? ` (${invalidas} inválida(s) ignorada(s))` : '';
    aviso((validas.length > 1 ? `${validas.length} chaves do Gemini salvas (rodízio ativo)` : 'Chave do Gemini salva') + extra);
    render(tela);
  };
  $('#f-ponte', tela).onsubmit = (e) => {
    e.preventDefault();
    const url = e.target.ponteUrl.value.trim();
    const token = e.target.ponteToken.value.trim();
    const modo = e.target.ponteModo.value;
    const motor = e.target.ponteMotor.value;
    const modelo = e.target.ponteModelo.value;
    salvarPonte({ url, token, modo, motor, modelo });
    setResumo(tela, 'cfg-sum-ponte', resumoPonte());
    setResumo(tela, 'cfg-sum-ia', resumoIa());
    aviso(url ? 'Ponte Privada salva neste aparelho.' : 'Ponte Privada desativada.');
  };
  $('[data-testar-ponte]', tela).onclick = async () => {
    const f = $('#f-ponte', tela);
    salvarPonte({ url: f.ponteUrl.value.trim(), token: f.ponteToken.value.trim(), modo: f.ponteModo.value, motor: f.ponteMotor.value, modelo: f.ponteModelo.value });
    setResumo(tela, 'cfg-sum-ponte', resumoPonte());
    setResumo(tela, 'cfg-sum-ia', resumoIa());
    const st = $('#ponte-status', tela);
    st.textContent = 'Testando conexão…';
    try {
      const r = await testarPonte();
      st.textContent = `Conectado! Motores: ${(r.motores || []).join(', ') || 'nenhum'}${r.modelo ? ` · modelo padrão: ${r.modelo}` : ''}${r.pausados?.agy ? ` · ${r.pausados.agy}` : ''}${r.contexto?.versao ? ` · memória do app: ${r.contexto.versao}, ${new Date(r.contexto.data).toLocaleDateString('pt-BR')}` : ''}${r.contexto?.aviso ? ` · ${r.contexto.aviso}` : ''}`;
    } catch (err) {
      st.textContent = err.message || 'Falha ao conectar à ponte.';
    }
  };
  $('#f-worker', tela).onsubmit = (e) => {
    e.preventDefault();
    const u = e.target.workerUrl.value.trim();
    salvarWorkerUrl(u);
    setResumo(tela, 'cfg-sum-worker', resumoWorker());
    setResumo(tela, 'cfg-sum-ia', resumoIa());
    aviso(u ? 'Worker Cloudflare salvo neste aparelho.' : 'Worker Cloudflare desativado.');
  };
  $('[data-testar-worker]', tela).onclick = async () => {
    const f = $('#f-worker', tela);
    salvarWorkerUrl(f.workerUrl.value.trim());
    setResumo(tela, 'cfg-sum-worker', resumoWorker());
    setResumo(tela, 'cfg-sum-ia', resumoIa());
    const st = $('#worker-status', tela);
    st.textContent = 'Testando Worker…';
    try {
      const r = await testarWorker();
      const iaTxt = r.ia ? (r.iaChaves > 1 ? `ativa (${r.iaChaves} chaves em rodízio)` : 'ativa') : 'pendente';
      st.textContent = `Conectado! IA compartilhada: ${iaTxt} · Drive permanente: ${r.drive ? 'ativo' : 'pendente'}.`;
    } catch (err) {
      st.textContent = err.message || 'Falha ao conectar ao Worker.';
    }
  };

  // cores: prévia ao arrastar o seletor, salva ao confirmar
  tela.oninput = (e) => {
    if (e.target.dataset.cor) aplicarCores({ ...cores(), [e.target.dataset.cor]: e.target.value });
  };

  tela.onchange = (e) => {
    if (e.target.id === 'vibrar') { try { localStorage.setItem('vibrar', e.target.checked ? 'sim' : 'nao'); } catch {} setResumo(tela, 'cfg-sum-ajuda', resumoAjuda()); if (e.target.checked) navigator.vibrate?.(15); return; }
    if (e.target.name === 'tr-modalidade') {
      const m = MODALIDADES_TREINO[e.target.value];
      if (!m) return;
      estado.config.equipamentosCasa = [...m.equipamentos];
      estado.config.treino = { ...(estado.config.treino || {}), modalidade: m.id, qtdHalteres: m.qtdHalteres, maxHalterKg: m.maxHalterKg };
      salvarConfig();
      setResumo(tela, 'cfg-sum-treino', resumoTreino());
      aviso(`Modalidade: ${m.nome}`);
      return;
    }
    if (e.target.name === 'tr-ciclo') {
      const v = Number(e.target.value);
      estado.config.treino = { ...(estado.config.treino || {}), cicloPadraoS: v, descansoCompostoS: v || 90 };
      salvarConfig();
      setResumo(tela, 'cfg-sum-treino', resumoTreino());
      aviso(v ? `Ciclo padrão: ${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')} min` : 'Ciclo desligado');
      return;
    }
    if (e.target.name === 'tr-barra') {
      const kg = lerNumero(e.target.value);
      if (!(kg >= 5 && kg <= 40)) { e.target.value = String(estado.config.treino?.barraKg ?? 20); return aviso('Use entre 5 e 40 kg.'); }
      estado.config.treino = { ...(estado.config.treino || {}), barraKg: kg };
      salvarConfig();
      aviso(`Barra: ${fmtNum(kg)} kg`);
      return;
    }
    if (e.target.name === 'ck-dia') {
      estado.config.checkinDia = Number(e.target.value) || 0;
      salvarConfig();
      aviso('Dia do check-in atualizado');
      return;
    }
    if (e.target.name === 'tr-preset-vol') {
      const pr = METAS_VOLUME_PRESETS[e.target.value];
      if (!pr) return;
      estado.config.treino = { ...(estado.config.treino || {}), presetVolume: pr.id, metasVolume: { ...pr.metas } };
      salvarConfig();
      aviso(`Metas: ${pr.nome}`);
      return;
    }
    if (e.target.name === 'ia-perfil-modelo') {
      salvarPerfilModelo(e.target.value);
      aviso(e.target.value === 'rapido' ? 'Perfil rápido ativado (Flash-Lite).' : 'Perfil equilibrado ativado (Flash).');
      return;
    }
    if (e.target.name === 'ia-limite') {
      const n = lerNumero(e.target.value);
      if (!(n >= 1 && n <= 500)) { e.target.value = limiteDiario(); return aviso('Use um número de 1 a 500.'); }
      definirLimite(n); aviso('Limite diário: ' + Math.round(n) + ' chamadas'); return;
    }
    if (e.target.dataset.distRef) {
      const refs = estado.config.refeicoes;
      const atualDist = { ...(estado.config.distRef || {}) };
      const v = Math.max(0, Math.min(100, lerNumero(e.target.value) || 0));
      atualDist[e.target.dataset.distRef] = Math.round(v * 10) / 10;
      estado.config.distRef = atualDist;
      salvarConfig();
      setResumo(tela, 'cfg-sum-dist', resumoDist());
      const soma = refs.reduce((s, r) => s + (Number(atualDist[r.id] ?? DIST_PADRAO[r.id] ?? 0) || 0), 0);
      const sEl = $('#dist-soma', tela);
      if (sEl) sEl.textContent = `Soma atual: ${fmtNum(Math.round(soma * 10) / 10)}%${Math.abs(soma - 100) > 0.5 ? ' (o app normaliza proporcionalmente)' : ' · ok'}`;
      return;
    }
    if (e.target.dataset.cor) salvarCores({ ...cores(), [e.target.dataset.cor]: e.target.value });
  };

  tela.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b || b.closest('#drive')) return;
    if ('tour' in b.dataset) return abrirTour();
    if ('notifTreino' in b.dataset) {
      if (typeof Notification === 'undefined') return aviso('Notificações não suportadas neste navegador.');
      try {
        const perm = await Notification.requestPermission();
        const st = $('#tr-notif-st', tela);
        if (perm === 'granted') {
          if (st) st.textContent = 'Ativado neste aparelho';
          b.textContent = 'Ativado';
          aviso('Aviso de treino esquecido ativado.');
        } else if (perm === 'denied') {
          if (st) st.textContent = 'Bloqueado nas configurações do navegador';
          b.disabled = true;
          aviso('Permissão de notificação negada.');
        }
      } catch { aviso('Não foi possível pedir permissão de notificação.'); }
      return;
    }
    if (b.dataset.paleta) {
      await salvarCores({ ...cores(), acento: b.dataset.paleta });
      $$('[data-paleta]', tela).forEach((x) => x.setAttribute('aria-pressed', x === b));
      $('[data-cor=acento]', tela).value = b.dataset.paleta;
      return;
    }
    if ('distPadrao' in b.dataset) {
      estado.config.distRef = { ...DIST_PADRAO };
      await salvarConfig();
      desenharDist(tela);
      aviso('Distribuição padrão restaurada (25 / 35 / 20 / 20 / 0%).');
      return;
    }
    if ('coresPadrao' in b.dataset) { await salvarCores({}); aviso('Cores padrão restauradas'); return render(tela); }
    if (b.dataset.csv) {
      const [diaryRows, workoutRows, pAtual] = await Promise.all([
        db.getAll('diary'),
        db.getAll('workouts').catch(() => []),
        pesoAtual().catch(() => estado.perfil?.peso || 0),
      ]);
      const diarios = diaryRows.map(([, d]) => d).filter((d) => Object.values(d.refeicoes).some((l) => l.length));
      if (!diarios.length) return aviso('Ainda não há dias registrados.');
      const ws = workoutRows.map(([, v]) => v).filter(Boolean);
      const nomes = Object.fromEntries(estado.config.refeicoes.map((r) => [r.id, r.nome]));
      const txt = b.dataset.csv === 'itens' ? csvItens(diarios, nomes)
        : csvTotais(diarios, (d) => metaDoDia(estado.metas, d.data, pAtual || estado.perfil?.peso || 0, { treino: diaTeveTreino(d, d.data, ws) }));
      await entregarArquivo(new Blob([txt], { type: 'text/csv' }), `diario-${b.dataset.csv}-${chaveData()}.csv`, 'Diário (CSV)');
      return;
    }
    if ('iaRemover' in b.dataset) { salvarChave(''); aviso('Chave removida'); return render(tela); }
    if ('exportar' in b.dataset) {
      b.disabled = true;
      try {
        const blob = await exportar($('#bk-fotos', tela).checked);
        const nome = `backup-calorias-${chaveData()}.json`;
        const arq = new File([blob], nome, { type: 'application/json' });
        if (navigator.canShare?.({ files: [arq] }) && (await confirmar('Compartilhar o backup (Drive, e-mail…)? Cancelar = só baixar.', { titulo: 'Exportar backup', ok: 'Compartilhar', cancelar: 'Só baixar' }))) {
          await navigator.share({ files: [arq], title: nome }).catch(() => {});
        } else {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob); a.download = nome; a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        }
        aviso(`Backup gerado (${Math.round(blob.size / 1024)} KB)`);
        infoBackup(tela);
      } catch (err) { console.error(err); aviso('Falha ao exportar: ' + err.message); }
      b.disabled = false;
      return;
    }
    if ('medirArm' in b.dataset) {
      b.disabled = true; b.textContent = 'Medindo…';
      try {
        const { medirArmazenamento } = await import('../armazenamento.js');
        const { STORES } = await import('../db.js');
        const r = await medirArmazenamento(db, STORES);
        const mb = (x) => `${fmtNum(Math.round((x / 1048576) * 10) / 10)} MB`;
        const linhas = Object.entries(r.porDono).sort((a, c) => c[1] - a[1]).map(([d, x]) => `<tr><td>${esc(d)}</td><td>${mb(x)}</td></tr>`).join('');
        $('#arm-det', tela).innerHTML = `<table class="tabela num"><tr><th>Site</th><th>Espaço</th></tr>${linhas}</table>
          <p class="mudo">O endereço arturaragao.github.io é dividido por todos os seus sites, por isso o total inclui o Rádio e o Pato. O Dieta não apaga dados dos outros sites.</p>`;
      } catch (err) { $('#arm-det', tela).textContent = 'Não consegui medir: ' + err.message; }
      b.disabled = false; b.textContent = 'Ver o que ocupa espaço';
      return;
    }
    if ('apagarTudo' in b.dataset) {
      if (!(await confirmar('Apagar TODOS os dados deste aparelho (diário, metas, alimentos, registros, fotos)?', { titulo: 'Apagar tudo', ok: 'Continuar', perigo: true }))) return;
      if (!(await confirmar('Tem certeza? Isso não pode ser desfeito. Recomendo exportar um backup antes.', { titulo: 'Apagar tudo', ok: 'Apagar tudo', perigo: true }))) return;
      await apagarTudo();
      location.hash = '';
      location.reload();
      return;
    }
    if (b.dataset.fonte) {
      const i = ESCALAS_FONTE.findIndex((v) => v >= escalaAtual() - 0.001);
      aplicarEscalaFonte(ESCALAS_FONTE[Math.min(ESCALAS_FONTE.length - 1, Math.max(0, (i < 0 ? 2 : i) + Number(b.dataset.fonte)))]);
      $('#fonte-val', tela).textContent = rotuloEscala();
      setResumo(tela, 'cfg-sum-aparencia', resumoAparencia());
      return;
    }
    if (b.closest('[data-seg=tema]')) {
      estado.config.tema = b.dataset.v; await salvarConfig(); aplicarTema(b.dataset.v);
      $$('[data-seg=tema] button', tela).forEach((x) => x.setAttribute('aria-pressed', x === b));
      setResumo(tela, 'cfg-sum-aparencia', resumoAparencia());
      return;
    }
    const refs = estado.config.refeicoes;
    if ('nova' in b.dataset) return editarNome('Nova refeição', '', (nome) => { refs.push({ id: uid(), nome }); });
    const li = b.closest('[data-i]');
    if (!li) return;
    const i = Number(li.dataset.i);
    if ('cima' in b.dataset && i > 0) [refs[i - 1], refs[i]] = [refs[i], refs[i - 1]];
    else if ('baixo' in b.dataset && i < refs.length - 1) [refs[i + 1], refs[i]] = [refs[i], refs[i + 1]];
    else if ('remover' in b.dataset) {
      if (refs.length <= 1) return aviso('Mantenha ao menos uma refeição.');
      const [rem] = refs.splice(i, 1);
      const distAnt = estado.config.distRef?.[rem.id];
      if (estado.config.distRef && rem.id in estado.config.distRef) delete estado.config.distRef[rem.id];
      aviso(`${rem.nome} removida`, { acao: async () => { refs.splice(i, 0, rem); if (distAnt !== undefined) { estado.config.distRef = { ...(estado.config.distRef || {}), [rem.id]: distAnt }; } await salvarConfig(); desenharRefs(tela); } });
    } else if ('renomear' in b.dataset) return editarNome('Renomear refeição', refs[i].nome, (nome) => { refs[i].nome = nome; });
    await salvarConfig();
    desenharRefs(tela);
  };

  function editarNome(titulo, valor, aplicar) {
    const p = abrirFolha(titulo, `<form id="fn"><label class="campo"><span>Nome</span><input type="text" name="nome" value="${esc(valor)}" maxlength="40"></label>
      <p class="erro" id="erro"></p><button class="btn prim bloco">Salvar</button></form>`);
    $('#fn', p).onsubmit = async (e) => {
      e.preventDefault();
      const nome = e.target.nome.value.trim();
      if (!nome) { $('#erro', p).textContent = 'Informe um nome.'; return; }
      aplicar(nome); await salvarConfig(); desenharRefs(tela);
      fecharFolha();
    };
  }
}

async function infoBackup(tela) {
  const meta = (await kvGet('meta', {})) || {};
  const dataBk = meta.ultimoBackup ? new Date(meta.ultimoBackup).toLocaleDateString('pt-BR') : '';
  const bkEl = $('#bk-info', tela);
  if (bkEl) bkEl.textContent = dataBk ? `Último backup: ${dataBk}.` : 'Nenhum backup feito ainda.';
  setResumo(tela, 'cfg-sum-bk-arq', dataBk ? `Último: ${dataBk}` : 'Exportar ou importar JSON');
  try {
    const persist = await navigator.storage?.persisted?.();
    const est = await navigator.storage?.estimate?.();
    const mb = est ? `${fmtNum(Math.round((est.usage / 1048576) * 10) / 10)} MB` : '';
    const armEl = $('#arm', tela);
    if (armEl) armEl.textContent = `Usando ${mb || '?'} · ` +
      `${persist ? 'armazenamento persistente (o navegador não apaga sozinho)' : 'armazenamento não persistente: faça backups'} · versão ${VERSAO_APP}.`;
    setResumo(tela, 'cfg-sum-arm', mb ? `${mb} · ${VERSAO_APP}` : `Versão ${VERSAO_APP}`);
  } catch {
    const armEl = $('#arm', tela);
    if (armEl) armEl.textContent = `Versão ${VERSAO_APP}.`;
    setResumo(tela, 'cfg-sum-arm', `Versão ${VERSAO_APP}`);
  }
}

function desenharRefs(tela) {
  const refs = estado.config.refeicoes;
  $('#refs', tela).innerHTML = refs.map((r, i) => `<li data-i="${i}" class="linha" style="gap:0">
    <button data-renomear style="flex:1">${esc(r.nome)}</button>
    <button class="ico" data-cima aria-label="Subir ${esc(r.nome)}" ${i === 0 ? 'disabled' : ''}>${ICONES.cima}</button>
    <button class="ico" data-baixo aria-label="Descer ${esc(r.nome)}" ${i === refs.length - 1 ? 'disabled' : ''}>${ICONES.baixo}</button>
    <button class="ico" data-remover aria-label="Remover ${esc(r.nome)}">${ICONES.lixo}</button></li>`).join('');
  setResumo(tela, 'cfg-sum-refeicoes', resumoRefeicoes());
  desenharDist(tela);
}

function desenharDist(tela) {
  const box = $('#dist-inputs', tela);
  if (!box) return;
  const refs = estado.config.refeicoes;
  const distNorm = distribuicaoRefeicoes(refs, estado.config.distRef || {});
  const bruto = estado.config.distRef || {};
  box.innerHTML = `<div class="cfg-dist-grid">${refs.map((r) => {
    const val = bruto[r.id] != null ? bruto[r.id] : (DIST_PADRAO[r.id] ?? Math.round((distNorm[r.id] || 0) * 100));
    return `<label class="campo cfg-dist-item"><span>${esc(r.nome)}</span>
      <input type="text" inputmode="decimal" data-dist-ref="${esc(r.id)}" value="${fmtNum(val)}" aria-label="Percentual de ${esc(r.nome)}"></label>`;
  }).join('')}</div>`;
  const soma = refs.reduce((s, r) => s + (Number(bruto[r.id] ?? DIST_PADRAO[r.id] ?? Math.round((distNorm[r.id] || 0) * 100)) || 0), 0);
  const sEl = $('#dist-soma', tela);
  if (sEl) sEl.textContent = `Soma atual: ${fmtNum(Math.round(soma * 10) / 10)}%${Math.abs(soma - 100) > 0.5 ? ' (o app normaliza proporcionalmente)' : ' · ok'}`;
  setResumo(tela, 'cfg-sum-dist', resumoDist());
}

/** Lista as cópias automáticas diárias e restaura uma (substitui os dados atuais, com confirmação). */
async function desenharCopias(tela) {
  const el = $('#copias', tela);
  if (!el) return;
  const { listarCopias, lerCopia } = await import('../instantaneos.js');
  const l = await listarCopias().catch(() => []);
  setResumo(tela, 'cfg-sum-copias', l.length ? `${l.length} ${l.length === 1 ? 'cópia salva' : 'cópias salvas'}` : 'Nenhuma cópia ainda');
  el.innerHTML = l.length ? l.map((c) => `<li><button type="button" data-copia="${c.data}"><span><span class="nome">${fmtData(c.data)}${c.data === chaveData() ? ' (hoje, ao abrir)' : ''}</span>
    <span class="mudo">${new Date(c.ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} · ${Math.max(1, Math.round(c.tamanho / 1024))} KB</span></span>
    <span class="btn texto peq">Restaurar</span></button></li>`).join('')
    : '<li class="mudo" style="padding:8px 0">A primeira cópia é feita na próxima abertura do app.</li>';
  el.onclick = async (e) => {
    const b = e.target.closest('[data-copia]');
    if (!b) return;
    const obj = await lerCopia(b.dataset.copia);
    if (obj) await confirmarEImportar(obj, ` da cópia automática de ${fmtData(b.dataset.copia)}`);
  };
}
