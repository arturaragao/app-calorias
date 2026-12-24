# PROGRESSO

**Etapa atual:** v66 (hidratação integrada ao clima real da localização — temperatura, umidade relativa do ar e Índice de Calor NOAA/Rothfusz via Open-Meteo com GPS automático ou escolha de cidade, somando perda estimada de suor e interação clima × treino no Diário, Registros › Água e Nutrição › Saúde; e suporte completo ao teclado do computador na folha de Quantidade para digitar valores, alternar unidade g/mL/porção e confirmar com Enter); antes: v65.

**Dieta v66 (2026-12-24)** — Clima na Hidratação e Teclado na Quantidade: (1) novo módulo `js/clima.js` usando Open-Meteo (sem chave de API, apenas coordenadas arredondadas ~1 km ou nome da cidade) para consultar temperatura máxima/atual e umidade relativa do dia, calcular o Índice de Calor (Rothfusz/NOAA) e estimar a perda extra por suor (0 mL em clima ameno/frio até +1.000 mL em calor extremo/úmido, mais +150 a +300 mL extras quando há treino em dia quente), integrado ao cálculo EFSA + peso + treino no Diário, em **Corpo › Registros › Água** (com GPS automático, busca de qualquer cidade e atualização silenciosa a cada 2 h) e em **Nutrição › Saúde**, com histórico local de 30 dias e fallback para o ajuste manual offline; (2) teclado físico do computador agora funciona direto na folha de **Quantidade** ao adicionar/editar alimentos (`0–9` e Numpad, `,` ou `.`, `Backspace`, `Delete`, `Enter` para confirmar e `g`/`m`/`p` para alternar entre Gramas, mL e Porção).

**Dieta v65 (2026-12-24)** — Sugestões, Teclado Desktop, Micronutrientes TBCA/TACO Automáticos e Visor de Quantidade: (1) **"O que comer agora"** agora barra pães refinados/industriais (hot-dog, hambúrguer, bisnaguinha, brioche, pão de forma branco/genérico, pão francês, pão doce, etc.) das sugestões saudáveis, priorizando pães integrais/com sementes e comida de verdade, e corrige títulos de 3 itens para português natural ("A, B e C" em vez de "A com B com C"); (2) no computador (`>= 960 px`), `Tab` avança para a próxima aba lateral e `Shift+Tab` volta para a anterior, sem atrapalhar formulários/modais e permitindo sair da busca vazia da aba Adicionar; (3) **equivalentes TBCA/TACO automáticos**: alimentos novos e existentes sem tabela de micronutrientes agora recebem e salvam automaticamente o equivalente TBCA/TACO mais fiel (escalado pelos macros) ao cadastrar, ao abrir a tela de Quantidade e em segundo plano no Diário e em Nutrição › Saúde (que passou a incluir os equivalentes na média do período), respeitando sempre a prioridade `impresso > equivalente TBCA/TACO > IA` e remoção manual; (4) **visor de Quantidade** trocado para texto fixo (`<span>`) no lugar de `<input>` com `field-sizing`, eliminando o corte de dígitos como `150 g` no celular.

**Dieta v64 (2026-12-24)** — UX, Sync, Ciência NOVA 4 e Responsividade: (1) folha de Quantidade redesenhada com seletor `Gramas / mL / Porção` à esquerda do número, atalhos `½ 1 1½ 2` à direita e cartão ilustrativo com gráfico donut SVG de calorias + `%` e gramas de Carb/Gorduras/Proteínas; (2) faixa de Projeto Integrado (Recomposição corporal) movida do Diário para o topo de **Corpo › Evolução**; (3) backup do Google Drive atualizado em segundo plano a cada 1h com token ativo e banner manual ocultado do Diário quando o sync em tempo real já está ativo; (4) **"O que comer agora"** reescrito com limites culinários realistas, compatibilidade entre ingredientes (sem misturas bizarras), prioridade para hábitos saudáveis e despensa opcional, mais integração direta com a **Nutricionista IA** com cache diário no card do Diário; (5) gesto de **segurar e arrastar item** entre refeições no Diário (touch e mouse) sem duplicar; (6) correção raiz do bug de item duplicado voltando após apagar (`moverItem` gira o `id` no destino, `removerItem` gira o `id` de sobrevivente duplicado para gerar tombstone, `mesclar.js` rastreia `ref:id` e deduplica refeições, e `backup.js` respeita `_apagados`); (7) distinção científica de ultraprocessados (NOVA 4 `Boa composição` vs `Atenção` vs `Ultraprocessado ruim`) baseada em matriz alimentar, densidade proteica/fibra e ingredientes críticos, separando ruins de boa composição na Saúde e no Diário; (8) correção do layout desktop da aba **Corpo** (que ficava com metade esquerda vazia) e melhoria responsiva de Evolução, Exames, Fotos e Nutrição em PC, tablet/paisagem e celular.

**Dieta v63 (2026-12-24)** — Busca, Performance e IA: (1) ao abrir a aba **Adicionar**, entra em Buscar e coloca o cursor automaticamente no campo de pesquisa; (2) busca agora encontra alimentos também pela **marca** (campo `marca` editável no cadastro e extraído de rótulos/OpenFoodFacts) e prioriza os alimentos **criados por você** e os **mais usados** antes de sugestões genéricas (respeitando relevância do termo digitado); (3) auditoria global corrigindo leituras duplicadas em Progresso/Diário/Config, consistência de dias de treino reais (`diaTeveTreino`) no TDEE/aderência/CSV, piso calórico por sexo no Projeto, preservação de favoritos/recentes/porções na mesclagem de backup, cache em sessão das análises da aba Nutrição e prevenção de timers duplicados no sync; (4) **Nutricionista IA** com cartões de ação em 1 toque (lançar refeições no Diário, adicionar itens à lista de compras, aplicar metas) e visão do saldo do dia + qualidade 7d + botão a partir de Exames e Saúde; **Personal IA** com atualização direta de rotina existente (`rotina_alvo_id`), aplicação em 1 toque de deload e metas de volume semanal, e gatilhos contextuais em Corpo, Editar rotina, Resumo pós-treino, `+` rápido e "Pergunte ao app". Testar no celular: abrir **Adicionar** e digitar direto (ou buscar uma marca sua), abrir **+ › Nutri IA** ou **Personal IA** e testar os novos atalhos.

**Dieta v62 (2026-12-24)** — Treino & Personal IA: (1) fadiga muscular ao vivo durante o próprio treino (`calcularFadigaAoVivo`), somando as séries concluídas na sessão ativa sobre a fadiga residual anterior no mini-mapa do topo, na folha "Distribuição e fadiga ao vivo" (mapa 3D ao vivo, barras por grupo com `% fadiga` + `+X% hoje` + séries e lista de sub-regiões ativadas) e na aba Corpo; (2) montagem científica de treinos no gerador inteligente e no Personal IA priorizando máxima evidência de hipertrofia (Tier S), coordenação motora/corpo inteiro (compostos antes de isoladores), consistência de 4–8 semanas para progressão de carga com variação estratégica após platô/ciclo longo, todos os exercícios compatíveis no dossiê (corrigindo corte de 90 itens), últimos 5 treinos detalhados, execução técnica por exercício, cargas pré-preenchidas pelo histórico e botão "Salvar rotina". Testar no celular: iniciar treino, marcar 3–4 séries e tocar em **Distribuição** para ver a fadiga subir ao vivo; abrir **Personal** e pedir "Monte meu treino de hoje pela ciência, fadiga e prioridades".

**Dieta v61 (2026-12-24)** — Treino: (1) "Substituir por semelhante" reescrito com similaridade de cosseno nos sub-músculos, exigência do motor primário e padrão biomecânico de movimento (evitando falsos positivos por categoria genérica), selo de afinidade %, avatar 3D, filtro de equipamentos e atalho "Escolher outro exercício"; (2) segurar e arrastar o cabeçalho de qualquer exercício no treino ativo (com compactação dos cartões durante o arraste e Desfazer) e na edição de rotina para reordenar; (3) auditoria visual dos 130 exercícios corrigindo 22 mídias incompatíveis (incl. Panturrilha Unilateral com Halter, Panturrilha Sentada, Panturrilha em Pé com Barra, Tríceps Testa Barra/Halter, Tríceps Francês Halter, Prancha, Supino Máquina, Flexora com Halter, Passada Caminhando com Barra, Thruster, Hang Clean, Agachamento Búlgaro Barra, Cossaco e Sissy) e priorizando o diagrama 3D exato sobre fallbacks antigos. Testar no celular: iniciar treino, segurar e arrastar um exercício para trocar de posição, tocar em `...` › Substituir por semelhante, e abrir Panturrilha Unilateral com Halter para conferir a imagem correta.

**Dieta v60 (2026-12-23)** — Ponte de IA: Antigravity religado sem nenhuma ferramenta (trava testada ao ligar e a cada versão), Helium/Neon no seletor, e memória atualizada do app no pedido dos dois motores. Testar no celular: Ajustes › IA › testar a ponte (mostra a versão da memória); Ler rótulo pelo Antigravity; perguntar ao Nutri "o que mudou na última versão do app?".

**Dieta v59 (2026-12-23)** — Segurança da ponte de IA: Antigravity pausado, Claude sem ferramentas e sem gravar conversa, erro genérico, uma chamada por vez com cancelamento, script `scripts/atualizar-ponte.ps1`. Testar no celular: Ler rótulo com o PC ligado; o seletor mostra o Antigravity pausado.

**Dieta v58 (2026-12-21)** — Toda imagem enviada para análise de IA (rótulo, prato, cardápio/receita, restaurante, laudo de exame, lista/cupom e geladeira) agora é salva imediatamente no aparelho e sincronizada na nuvem até ser concluída ou descartada, com exclusão sincronizada (tombstone) entre dispositivos; corrige o alinhamento do banner "Continuar rótulo" (removendo o conflito com `button.nota`) e unifica todos os rascunhos em cards horizontais com miniatura real, status, botão Continuar/Reenviar e botão descartar no Diário e em Adicionar.

**Dieta v57 (2026-12-21)** — Corrige `scripts/ponte-ia.mjs` (flags do `agy` antes de `-p` e nomes reais de modelo `Gemini Helium (Low/Medium)` / `Gemini Neon (Medium)` + `--model haiku|sonnet` no Claude + cache de `/health`); adiciona ping rápido (2,5 s) para nunca travar 90 s quando o Tailscale está offline; `Ler rótulo` passa a detectar Tailscale automaticamente como padrão com seletor rápido de motor (Antigravity / Claude Code / Gemini) e perfil (Rápido / Equilibrado / Mais analítico), além de botões Cancelar e Usar Gemini durante o carregamento.

**Dieta v56 (2026-12-21)** — Remove o aviso "IA do Chrome não disponível neste aparelho" e recolhe o campo opcional de chave local quando o servidor compartilhado está ativo; atualiza mensagens antigas de "cadastre sua chave" em Nutrição, Assistentes IA e erro interno para orientar o login Google no topo.

**Dieta v55 (2026-12-21)** — Corrige `Configurações › IA`, que mostrava "Sem chave do Gemini" mesmo com o servidor Cloudflare ativo; agora consulta o servidor (`/health`), exibe quantas chaves estão em rodízio e orienta quando falta conectar a conta no topo.

**Dieta v54 (2026-12-20)** — Câmera traseira direta via `getUserMedia` (fallback para `<input capture="environment">`) em rótulo, prato, cardápio, restaurante, fotos de refeição, progresso corporal, exames e lista/cupom; compressão de rótulo otimizada (1152 px / 0,74); `thinkingBudget: 0` no Gemini 2.5 e timeout 28 s com fallback real entre modelos e rodízio de múltiplas chaves Google (até 3+ contas) no app e no Cloudflare Worker (`GEMINI_API_KEYS`); limite diário padrão subiu de 20 para 60; plano B no rótulo para copiar prompt, abrir app Gemini/Claude e colar resposta JSON.

**Dieta v53 (2026-12-20)** — Implementação completa das 8 melhorias: (1) itens recorrentes com 1 toque por dia da semana e sincronização; (2) gerador de séries de aquecimento arredondadas para barra/anilhas da casa, halteres e máquinas; (3) saldo semanal ("banco da semana") de kcal e proteína no Diário sem vermelho punitivo; (4) gasto real (TDEE) resiliente a lacunas ≥4 dias e oscilações hídricas (pós-plantão/fase do ciclo), segurando ajuste no check-in semanal; (5) troca rápida de exercício por equivalente compatível com equipamento de casa; (6) prontidão diária (sono, dor articular, plantão, ciclo) integrada ao cartão Treino de hoje e ao dossiê IA; (7) indicador de pulsos proteicos (limiar de leucina) no resumo do Diário; (8) modo Dia de Plantão com horários flexíveis e Chef priorizando opções portáteis.

**Dieta v52 (2026-12-20)** — Corrige `ReferenceError: navIniciada is not defined` em `js/layout.js` (que bloqueava Diário, Adicionar, Evolução e Registros); limpa listeners de arraste ao trocar de tela em `app.js`/`corpo.js` e liga arraste na aba Adicionar; `situacoesSemana` no Diário agora considera `workouts` registrados; salvar modalidade em Treino restaura `maxHalterKg` (24 kg) ao voltar de Academia Completa; evita religar arraste da `.nav` a cada `hashchange`.

**Dieta v48 (2026-12-20)** — Antigravity (2 tarefas) + Duet: + fixo em coluna de 44 px e nome com reticências; unidade padrão g/mL; % kcal de ultraprocessados (NOVA), aviso ao passar de 2.000 mg de sódio, contador de plantas distintas na semana (meta 30); equivalente TBCA/TACO para micronutrientes (impresso > equivalente > estimado por IA, com origem visível); reabrir folha de quantidade/rótulo após recarga. 281 testes.

**Dieta v47 — Velocidade, sync sem perda e sem recarregar sozinho (v47, 2026-12-20)**
- **Velocidade:** espelho do IndexedDB em memória; Diário e Corpo pintam antes e completam depois. Medido (CPU 4×, 365 dias, 250 treinos, aba já visitada): Diário pinta 300–366 → 110–145 ms; leituras do banco no Diário ~680 → ~85 ms; maior travamento do Corpo ~230 → ~60 ms.
- **Sync:** sessão do Worker obtida sozinha (causa das mudanças do notebook que não chegavam ao celular); bolinha de status no topo; mesclagem por item do diário (cliente e servidor) com marca de exclusão.
- **Recarregamento:** atualização só com tela livre ou no toque de "Nova versão"; rascunho das folhas no IndexedDB.
- **Para ativar no servidor:** rodar `worker/publicar.ps1`.

**Dieta v46 — Melhorias estilo MacroFactor (v46, 2026-12-20)**
- **Gráficos (`js/progress.js`, `js/chart.js`, `js/views/progresso.js`):** Tendência de peso (lilás `#a78bfa`) com pontos discretos da balança apenas nos dias reais (interpolação linear só para desenhar a linha de tendência), topo com `Tendência média` grande e cápsulas `Balança`/`Diferença`, seletor `1S 1M 3M 6M 1A Tudo` em pílula e scrubbing por `pointer events` (dedo e mouse). Gasto estimado (cobre/pêssego `#e8956a`) com faixa sombreada de variação/confiança e cursor vertical. Novos cartões `Mudanças de peso` e `Mudanças no gasto` com janelas de 3, 7 e 14 dias e mini-gráfico (sparkline).
- **Registrar em lote (`js/diary.js`, `js/views/adicionar.js`, `css/app.css`):** botão `+` redondo em cada linha marca o alimento no lote (vira `✓`, porção padrão = última usada), topo mostra cápsula `kcal da seleção / meta do dia`, tocar no nome continua abrindo a tela de quantidade e o botão fixo `Registrar (N)` grava todos de uma vez com `Desfazer`.
- **Sugestões por horário e favoritos (`js/diary.js`, `js/views/adicionar.js`):** seção `Sugestões das HHh` com os alimentos mais registrados na janela circular de ±1 h nos últimos 30 dias (`sugestoesPorHorario`, função pura), e `Favoritos` em fileira horizontal de ícones redondos com `+` usando ícones Lucide do sprite por grupo do alimento (sem emoji).
- **Busca embaixo no celular (`js/views/adicionar.js`, `css/app.css`):** no celular, busca em pílula fixa na base acima da barra de abas com abas `Código · Buscar · IA · Rápido · Biblioteca` no topo ligadas às funções existentes (scanner, busca, foto/falar/rótulo/cardápio IA, adição rápida com conferência kcal×macros, meus alimentos/receitas). No PC, busca fica no topo.
- **Check-in semanal em 2 passos (`js/checkin.js`, `js/views/checkin-ui.js`, `js/views/config.js`):** dia configurável em Configurações (padrão segunda-feira), cartão discreto no Diário quando disponível (`checkinDisponivel`) e ritual guiado em 2 passos (1: resumo com Δ tendência de peso, gasto médio, aderência % e média kcal/proteína; 2: meta sugerida com `Aplicar`, `Ajustar` ou `Manter` + `Desfazer`).
- **Amostras visuais:** 3 HTML estáticos com dados fictícios em `.agy-saida/dieta-v46/amostras/` (`evolucao.html`, `adicionar.html`, `checkin.html`) importando o CSS real do app.

**Dieta v45 — Sincronização imediata (v45, 2026-12-20)**
- **Servidor:** Durable Object `ContaSync` (SQLite por conta) com registros por chave + seq, histórico das versões substituídas e tombstones; rotas `/sync/enviar`, `/sync/puxar`, `/sync/ws`, `/sync/historico(/recentes)`, `/sync/estado`; `worker/publicar.ps1` (deploy + /health).
- **Cliente:** `js/sync.js` (outbox no IndexedDB v4, envio agrupado 400 ms com retentativa, WebSocket + puxadas, primeira sincronização com mesclagem do Drive), `js/sync-rede.js`, `js/views/sync-ui.js` (detalhes do indicador e "Alterações recuperáveis"); indicador honesto verde/amarelo/cinza; aviso ao sair com pendências; Drive só como backup diário.
- **Testes:** servidor (SQLite real do Node) e cliente (2 aparelhos com servidor falso) ligados em `tests/run.js`; runner agora espera testes assíncronos.
- **Worker publicado em 20/12** (/health com sync=true); falta testar celular + PC na mesma conta.

**Dieta v44 — Correções da Auditoria e Treino Esquecido (v44, 2026-12-20)**
- **Correções (A1–A15):** guardas `seqNav` corrigidas em `views/nutri.js`; `motorIA`/`lerReceitaLink`/401 no `js/ia.js` integrados ao Worker; `maxHalterKg` preservado (null em academia completa); `#tr-crono-topo` corrigido; `sugerirProximaCarga` recebe `{ equipamentos, maxHalterKg }`; `kv/treinoAtivo` silenciado no sync e `agendarPush` respeita `auto`; bloqueio contra ressuscitar treino já concluído; hardening do Worker (`tokeninfo`, limite 8 MB, chaves permitidas, cota diária KV 400/dia, CORS vazio sem `Origin`) e HTTPS no `worker-cli.js`; escape `esc()` em erro de rota e `<style id="cores-usuario">` sem `document.write`; cleanup de listener/`IntersectionObserver` em `adicionar.js`; `diaTeveTreino` compartilhado; alvos de toque ≥ 44 px, contraste AA e `font-size: 16px` no `treino.css`; cache de dados separado `calorias-dados-v1` no `sw.js`; textos atualizados para `Dieta` e `Configurações`.
- **Treino esquecido (B1–B6):** `feitaEm` por série e `ultimaAtividadeMs`; folha `Concluir treino` com início/fim editáveis, sugestão automática (`última série feita + 3 min` após 30 min ocioso) e validação > 4 h; edição do início tocando no cronômetro; botão `Editar horário` no histórico; aviso `Você terminou o treino?`, selo na aba Treino, título `• Treino em andamento`, notificação local via SW (com botão de permissão em Configurações › Treino); correção única `kv/fix-duracao-2026-12-19` para treinos do dia 19/12/2026 com duração > 4 h.

**Dieta v43 — Persistência Blindada, Fim da Corrida de Abas, Replicação de Séries, Progressão Realista e Contagem Correta de Séries (v43, 2026-12-19)**
- **Corrida de abas e proteção durante treino (`js/app.js`, `js/views/diario.js`, `js/views/treino.js`, `js/views/progresso.js`, `js/views/adicionar.js`, `js/views/nutri.js`):** contador global `navSeq` cancela qualquer renderização antiga após `await`s, impedindo que uma aba mais lenta (ex.: Diário) sobrescreva a aba que o usuário acabou de abrir (ex.: Treino). Atualizações do Service Worker e sincronização remota do Drive nunca recarregam nem sobrescrevem `#tela` enquanto houver treino em andamento.
- **Persistência blindada do treino ativo (`js/views/treino.js`):** `gravarAtivo` grava timestamp `_salvoEm`, salva sincronamente em `localStorage` e espelha em IndexedDB (`kv/treinoAtivo`), além de salvar automaticamente em `pagehide` e `visibilitychange` (`hidden`). Ao reabrir o app, restaura o registro mais recente.
- **Timer desativado por padrão (`js/views/treino.js`):** concluir uma série não dispara mais o timer automaticamente; ele só inicia se o usuário tocar no botão de relógio no topo.
- **Replicação automática estilo Hevy (`js/views/treino.js`):** alterar kg ou reps (digitando ou via `−/+`) replica automaticamente para as séries seguintes ainda não concluídas e não personalizadas manualmente. Edições manuais em séries posteriores são preservadas e flags temporárias são limpas ao concluir o treino.
- **Progressão realista automática (`js/treino.js`, `js/views/treino.js`):** `sugerirProximaCarga` agora considera equipamento e limite máximo de halter (`maxHalterKg`, ex.: 24 kg — no teto sugere mais repetições em vez de peso impossível) e usa incrementos realistas por faixa de carga.
- **Contagem científica de séries por grupo (`js/treino.js`, `js/mapa-muscular.js`, `js/views/treino.js`):** corrigido o bug em que 3 séries de costas somavam 8,4 (somava sub-regiões do mesmo grupo). Nova `contarSeriesPorGrupo` usa o maior peso por grupo no exercício: primário (`>= 0.75`) = `1.0`, secundário relevante (`0.35–0.74`) = `0.5`, estabilizador mínimo = `0`. Ex.: 3 séries de remada = `3 Costas` + `1,5 Braços`.
- **Cabeçalho limpo da sessão ativa (`js/views/treino.js`, `css/treino.css`):** removidos `Duração` (já está no topo fixo) e `Volume`; agora mostra `Séries feitas/total`, chips ao vivo por agrupamento muscular e o botão `Distribuição` com mini-mapa 3D.
- **Verificações:** 201/201 testes aprovados (`npm test`) e auditoria de segredos sem novos achados (`tests/run.js:375` pré-existente).

**Dieta v42 — Abertura Instantânea, Swipe de Série Fluido, Filtro Rigoroso de Equipamentos e Auto-Cura do Catálogo (v42, 2026-12-19)**
- **Velocidade instantânea (`js/db.js`, `js/views/progresso.js`, `js/app.js`):** cache em memória (`allCache`) para `getAll()` de todas as stores exceto `photos` (invalidado automaticamente em `put`/`del`/`replaceStore`), tornando trocas de aba instantâneas (<1 ms); `Corpo · Evolução` não bloqueia mais no `await carregarBase()` de 3 MB (renderiza imediato e completa micronutrientes em segundo plano); `aquecer-cache` do SW adiado para 10 s e 1º pull do Drive para 1,8 s.
- **Swipe para excluir série corrigido (`js/views/treino.js`, `css/treino.css`):** removido o bloqueio em `button/input` que impedia arrastar sobre a fileira; agora funciona arrastando **para a esquerda ou para a direita** (limiar 60 px) com `setPointerCapture`, `blur()` de inputs e supressão de clique acidental (`ignorarCliqueRow`). Fundo vermelho `Excluir` visível nos dois lados.
- **Filtro rigoroso de equipamentos (`js/exercicios.js`):** nova `inferirEquipamentosDoNome()` combina equipamentos declarados + inferidos pelo nome (`polia_cabo`, `barra_fixa`, `paralelas`, `extensora_flexora`, `smith`, `maquinas`, `barra_olimpica`, `halteres`, `banco`). No modo *Só halteres + peso corporal*, nenhum exercício de polia, cabo, corda, máquina ou barra vaza (mesmo customizados com lista vazia).
- **Auto-cura do catálogo (`js/exercicios.js`, `js/exercicios-midia.js`, `js/views/treino.js`):** `enriquecerExercicio()` corrige acentos corrompidos/CJK/mojibake e infere `categoria` e `submusculos` válidos pelo nome para exercícios sem mapa muscular (customizados do Hevy e extras). `imagensExercicio(id, nome)` faz fallback por nome normalizado quando o ID customizado não está no mapa direto, garantindo bonequinho 3D (RepCount ou anatômico colorido) em 100% dos exercícios.
- **Verificações:** 201/201 testes aprovados (`npm test`, incluindo bloqueio de polia/cabo/máquina e auto-cura de exercícios corrompidos) e auditoria de segredos sem novos achados (`tests/run.js:375` pré-existente).

**Dieta v41 — Worker Cloudflare Ativo, Clique-e-Segurar no `+ Adicionar`, Atalhos Diretos e Treino Automático no Diário (v41, 2026-12-19)**
- **Worker Cloudflare no ar (`worker/wrangler.toml`, `js/worker-cli.js`):** publicado em `https://dieta-api.artur123452010.workers.dev` com `DIETA_KV` e os 5 segredos configurados exclusivamente via Cloudflare Secrets (`/health`: `ok: true, ia: true, drive: true`). Definido como `WORKER_URL_PADRAO` em `js/worker-cli.js` (desativável se o usuário limpar o campo) para conectar automaticamente Artur e Juliana em qualquer celular ou PC.
- **Clique-e-segurar restaurado (`js/app.js`, `js/views/acoes.js`):** segurar 450 ms ou arrastar para cima no botão `+ Adicionar` da barra reabre a grade de ações rápidas (Buscar alimento, Código de barras, Foto do prato, Ler rótulo, Falar, Água, Peso, etc.).
- **Atalhos diretos na aba Adicionar (`js/views/adicionar.js`, `css/app.css`):** nova faixa fixa `.add-rapidas` com 4 botões logo abaixo da busca (**Foto do prato**, **Código**, **Falar/texto**, **Ler rótulo**), sem precisar rolar para o lado, além de suporte a `?rotulo=1`.
- **Botão manual de Treino removido do Diário (`js/views/diario.js`):** removido `data-treino` e `alternarTreino()`; o Diário agora consulta `workouts` ao carregar a data e combina com a tag gravada automaticamente por `finalizarSessao`, exibindo apenas o selo informativo não-clicável quando houve treino naquele dia.
- **Verificações:** 201/201 testes aprovados (`npm test`), auditoria de segredos sem novos achados (`tests/run.js:375` pré-existente).

**Dieta v40 — Armazenamento Leve, Acentos, Avatares RepCount, Visual MacroFactor e Worker Cloudflare (v40, 2026-12-19)**
- **Armazenamento leve (`sw.js`, `js/versao.js`, `index.html`):** removido cache de respostas opacas `calorias-midia-v1` (causava ~7 MB de padding por imagem/vídeo no Chromium, chegando a 895,7 MB); `activate` remove caches `calorias-*` antigos automaticamente. Pasta local `media/repcount/` (589 arquivos / 56,48 MB) apagada do PC após validar `exercicios-repcount.json` e `js/exercicios-midia.js`.
- **Acentos corrompidos (`js/treino.js`, `js/treino-pro.js`, `js/views/treino.js`):** `limparTextoCorrompido` expandido com escapes Unicode para mojibake UTF-8-como-Latin1 (mantendo CJK `\u4E00-\u9FFF` e `\uFFFD`) e aplicado em `carregarDados`, `historicoDetalhadoExercicio`, `folhaDetalheRotina`, `folhaDetalheSessao` e `htmlAbaHistorico`.
- **Avatares RepCount e prévia de treino (`css/treino.css`, `js/views/treino.js`):** `.hv-ex-ava.rc-ava img` ajustado para isolar o boneco 3D da esquerda; `folhaDetalheRotina` exibe `X exercícios · Y séries` + chips compactos por agrupamento muscular (sem `kg`/`reps`) + cartões limpos por exercício (estilo Foto 9).
- **Gráfico de exercício e modais desktop (`js/treino-pro.js`, `js/views/treino.js`, `css/app.css`):** padrões alterados para `Todo o histórico` e `Melhor volume de série`; `graficoExercicioSVG` com gradiente, eixo Y e tooltip/cursor interativo (`ligarGraficoExercicio`); `.folha .painel` alargado para `740px` em telas ≥960 px.
- **Visual MacroFactor + Apple em `Corpo · Evolução` (`js/chart.js`, `js/views/progresso.js`, `css/app.css`):** períodos `1S | 1M | 3M | 6M | 1A | Tudo`; acentos distintos por cartão (roxo `#a78bfa` Tendência de peso com deltas `3d/7d/30d`, coral `#fb923c` TDEE, azul `#1a8cff` Calorias/semana, esmeralda `#34d399` Composição), preenchimento degradê sob a linha e grid 2 colunas no desktop.
- **Cloudflare Worker (`worker/wrangler.toml`, `worker/src/index.js`, `js/worker-cli.js`, `js/auth.js`, `js/drive.js`, `js/ia.js`, `js/views/config.js`):** backend opcional pronto para deploy único (`dieta-api`) com login Google restrito (`ALLOWED_EMAILS`), refresh permanente do Drive no KV e proxy Gemini compartilhado (`GEMINI_API_KEY` única para Artur e Juliana em qualquer dispositivo, sem PC ligado). Fallback transparente para GIS + chave local / Ponte Privada.
- **Verificações:** 201/201 testes aprovados (`npm test`), auditoria de segredos sem novos achados (`tests/run.js:375` pré-existente) e 4 prints reais inspecionados (`v40_detalhe_desktop`, `v40_ex_chart_desktop`, `v40_evolucao_desktop`, `v40_evolucao_mobile`).

**Dieta v39 — Performance Real, Sync Honesto + Renovação no Clique, Adicionar, Configurações e Biblioteca RepCount Completa (v39, 2026-12-19)**
- **Performance real (`js/db.js`, `js/backup.js`, `js/foods.js`, `js/views/diario.js`, `js/app.js`, `sw.js`):** novo `replaceStore(store, entries)` executando `clear()` + todos os `put()` em **1 única transação IndexedDB** (elimina o travamento de dezenas de segundos ao importar/sincronizar backups do Drive); índice da base TACO (`foods.json`) construído em lotes assíncronos (`criarIndiceAsync`) sem travar a interface; `desenharAgora` e aquecimento da base TACO adiados para depois da pintura inicial; `aquecerCache()` no SW reduzido para 3 arquivos por lote com pausa de 150 ms.
- **Sync honesto e renovação silenciosa (`js/drive.js`, `js/app.js`, `js/views/drive-ui.js`):** indicador só exibe verde (`Sync · HH:MM`) após confirmação real do Drive nesta sessão (`verificadoNestaSessao`). Após login Google, o app agora **sempre** checa e mescla novidades do Drive mesmo se já houver perfil local. Implementado `renovarNoClique()` (mesmo padrão do Rádio) para renovar o token vencido no próximo toque sem aviso técnico, com cooldown de 10 min. Texto de erro antigo de “1 hora” removido do cartão de Configurações.
- **Aba `+ Adicionar` restaurada + Open Food Facts (`index.html`, `js/app.js`, `js/views/adicionar.js`, `css/app.css`):** `+ Adicionar` voltou para a barra inferior/lateral (6 destinos: `Diário | Adicionar | Nutrição | Treino | Corpo | Config.`). Pressionar **Enter** na busca sem resultados locais dispara automaticamente a consulta no Open Food Facts; botão redesenhado com ícone de lupa limpo e fundo tonal.
- **Configurações renovadas (`js/views/config.js`, `js/views/atalhos-ui.js`, `js/layout-ordem.js`, `css/app.css`):** renomeado `Ajustes` → `Configurações`, adicionado cartão **Configurações de treino** (modalidade, ciclo padrão, barra olímpica, meta semanal), rótulos de `Organizar telas` atualizados (`Corpo · Registros`, `Corpo · Evolução`), e blocos longos transformados em seções retráteis (`<details>`) fechadas por padrão (`Atalhos, rotinas e jejum`, `Organizar telas`, `Cores avançadas`, `Cópias automáticas`, `Ponte Privada`).
- **Biblioteca RepCount completa (`scripts/baixar_repcount.py`, `exercicios-repcount.json`, `js/exercicios.js`, `js/exercicios-midia.js`, `js/views/treino.js`):** script 0-token atualizado para varrer os **508 slugs** e ler os títulos PT-BR das 16 páginas musculares (**487 metadados PT-BR**). **588 arquivos** (.jpg + .mp4) baixados localmente em `media/repcount/` (gitignored). Novo `exercicios-repcount.json` leve com **264 exercícios extras verificados** (total **394 exercícios** com fotos/vídeos 3D carregados sob demanda no seletor, sem pesar na abertura).
- **Verificações:** 200/200 testes aprovados (`npm test`, incluindo `replaceStore` e `exercicios-repcount.json`), auditoria de segredos sem novos achados (`tests/run.js:375` pré-existente) e 3 prints reais inspecionados (`v39_nav_mobile`, `v39_config_mobile`, `v39_config_desktop`).

**Dieta v38 — RepCount 3D, Script 0-Token, Personal IA e Nutricionista IA com Memória Integrada (v38, 2026-12-19)**
- **Downloader RepCount 0-token (`scripts/baixar_repcount.py`, `scripts/repcount-map.json`, `.gitignore`):** script Python paralelo (biblioteca padrão) que lista os 508 slugs do RepCount, casa com o catálogo, verifica HTTP 200 e baixa fotos `.jpg` e vídeos `.mp4` para `media/repcount/` (ignorado no git para manter o repo leve). Cobertura verificada: **111/130 exercícios (88 com vídeo MP4)**, com 199 arquivos baixados localmente em 21 s. Flag `--todos` baixa os ~508 exercícios.
- **Avatares 3D e vídeos no app (`js/exercicios-midia.js`, `js/views/treino.js`, `css/treino.css`, `sw.js`):** avatares circulares dos exercícios exibem as ilustrações 3D de pose do RepCount (com fallback automático para o boneco anatômico offline se offline/erro). Folha de detalhe do exercício reproduz o vídeo MP4 em loop (`play/pause` e alternância `Demonstração | Músculos`). Service Worker guarda fotos/vídeos vistos em cache persistente (`calorias-midia-v1`) para reabrir offline instantaneamente.
- **Motor de IA aprimorado (`js/ia.js`, `scripts/ponte-ia.mjs`, `js/views/config.js`):** `MODELOS` atualizado para `gemini-2.5-flash` / `gemini-2.5-flash-lite` / `gemini-2.0-flash` / `gemini-3-flash-preview`, com seletor **Equilibrado (Flash) vs Rápido e econômico (Flash-Lite)** em Ajustes. Ponte Privada agora aceita `PONTE_MODELO` (padrão `helium` no `agy -p`) e informa o modelo no `/health`.
- **Memória longitudinal integrada + Especialistas IA (`js/coach-memoria.js`, `js/views/especialista-ui.js`, `js/views/treino.js`, `js/views/nutri.js`, `css/app.css`):** dossiê compacto juntando Treino (28 d), Dieta e micros (14 d), peso/tendência, despensa, equipamentos e até 40 fatos duráveis salvos no `config.iaMemoria` (sincronizados automaticamente pelo Google Drive). Nova aba **Personal** no Treino (com botão **Iniciar treino sugerido** direto no chat) e **Nutri IA** em Nutrição, ambos com bloco expansível **Base científica / Para aprender**, chips rápidos e tela **Memória** para ver/adicionar/remover fatos.
- **Verificações:** 199/199 testes aprovados (`npm test`), auditoria de segredos sem novos achados (`tests/run.js:375` pré-existente) e 3 prints reais inspecionados (`v38_treino_repcount`, `v38_personal_desktop`, `v38_nutri_ia_mobile`).

**Dieta v37 — Velocidade Instantânea, Sync Automático Drive, Teclado Compacto e Layout Desktop (v37, 2026-12-19)**
- **Abertura e troca de abas instantâneas (`sw.js`, `js/app.js`, `js/state.js`, `js/foods.js`, `js/views/nutri.js`, `js/views/adicionar.js`, `js/views/treino.js`):** Service Worker mantém `CORE_SHELL` leve na instalação e aquece silenciosamente todo o restante (`ARQUIVOS`, `foods.json`, `porcoes.json` e telas) em lotes de 6 em segundo plano (`aquecer-cache`). `modulosCache` elimina re-import dinâmico e reflow forçado ao trocar abas; `carregarEstado()` e `adicionar.js` paralelizam leituras com `Promise.all`; `carregarBase()` deduplica fetch simultâneo; `nutri.js` abre `Despensa` imediatamente sem bloquear na base TACO; `treino.js` reaproveita dados em memória enquanto `alteradoEm` não muda.
- **Sincronização automática bidirecional no Google Drive (`js/db.js`, `js/auth.js`, `js/backup.js`, `js/drive.js`, `js/app.js`):** toda alteração local agenda envio automático em ~1,5 s (`agendarPush`), e o app confere novidades remotas na abertura, ao voltar à aba/foco, ao reconectar internet e a cada 25 s enquanto visível (`puxarSeMaisNovo`). Nova função `mesclarBackup` une diário (preservando itens confirmados sobre planejados e unindo etiquetas), treinos, rotinas, pesos, água, despensa e notas sem perder registros de nenhum aparelho. Importação remota pausa eventos de alteração para evitar eco. `hint: email` salvo apenas localmente (nunca no repo) facilita renovação do token com 1 toque. Indicador discreto de status na barra lateral do computador.
- **Folha de adicionar alimento compacta (`js/views/quantidade.js`, `css/app.css`):** ações secundárias (`Favoritar`/`Editar`) compactas no topo, teclado numérico e visor menores, resumo de macros e prévia enxutos, seletor de refeição lado a lado com o botão **Adicionar** (100% visível sem rolar a tela) e chave **Planejado** movida para o final, abaixo do botão.
- **Layout adaptativo para computador (`index.html`, `css/app.css`, `css/treino.css`, `js/views/treino.js`):** em telas ≥960 px, barra inferior vira **barra lateral fixa à esquerda** (224 px) com marca **Dieta** e indicador/botão de sincronização; conteúdo expande até 1.180 px; **Diário** ganha 2 colunas via CSS Grid preservando a ordem do `Organizar`; **Meus treinos** vira grade 2×2; **Corpo** exibe boneco 3D à esquerda e lista de volume/prioridades à direita.
- **Verificações:** 197/197 testes aprovados (`npm test`, incluindo `mesclarBackup`), auditoria de segredos sem novos achados (apenas `tests/run.js:375` sintético pré-existente) e 4 prints reais inspecionados (`v37_qtd_mobile`, `v37_diario_desktop`, `v37_treinos_desktop`, `v37_corpo_desktop`).

**Dieta v36 — Login Google Obrigatório, Drive Individual, Metas Científicas e Sessão Ativa Refinada (v36, 2026-12-19)**
- **Login Google obrigatório + Drive automático (`js/auth.js`, `js/drive.js`, `js/app.js`):** exige conta Google autorizada (allowlist por hash SHA-256 com sal — zero e-mails em texto puro) na abertura em qualquer aparelho, usando o mesmo Client ID OAuth público do Rádio/Pato e escopo `drive.file`. Após o login, vincula e sincroniza automaticamente o backup individual no Google Drive (restaurando se não houver perfil local). `sairConta()` limpa sessão, token e `fileId` para evitar conflito ao trocar de conta.
- **Metas científicas de volume semanal (`js/exercicios.js`, `js/views/treino.js`):** 3 presets editáveis (`Foco Superior`, `Foco Inferiores`, `Equilibrado`, com seleção automática inicial por perfil de conta), folha `Metas de volume semanal` com ajuste `−/+` por grupo muscular e exibição `séries7d / meta` na aba `Corpo`.
- **Correção de acentos, renomeação e 4 treinos limpos (`js/treino.js`, `js/exercicios.js`, `js/views/treino.js`):** decodificação robusta de CSV (`UTF-16LE/BE`, `UTF-8` estrito, `Windows-1252`) e limpeza de acentos corrompidos (`Bíceps`, `Tríceps`). `extrairRotinasDoHistorico` ignora títulos genéricos do Hevy e sessões com menos de 2 exercícios; `Enxugar do histórico` substitui chaves antigas `hist-*`. UI renomeada de `Rotinas` para `Treinos` / `Meus treinos` / `Novo treino` / `Começar treino` / `Editar treino` (com avatares anatômicos preservados em `Editar treino`). 4 treinos padrão `Superior` e 4 `Inferior`.
- **Catálogo 130 + mapa 3D rápido e avatares sem corte (`js/exercicios.js`, `js/exercicios-midia.js`, `js/mapa-muscular.js`, `index.html`, `sw.js`):** +12 exercícios clássicos verificados (130/130 com mídia). Pré-carregamento e precache de `icons/corpo-anatomia.png` para abertura rápida. Enquadramento inteligente nos avatares (pernas/panturrilha por inteiro sem corte). Seleção múltipla de músculos no boneco 3D para montar treino combinado.
- **Sessão ativa refinada (`js/views/treino.js`, `css/treino.css`):** fileiras finas, botões `−/+` ao lado de `KG` (±2 kg) e `Reps` (±1 rep) mantendo digitação direta (corrigida especificidade `.hv-num-wrap .hv-inp` sobre `input[type=text]` global), arrastar para a esquerda para excluir série (com Desfazer, e sem vazamento vermelho no canto esquerdo), marcação `F` (Falha), troféu dourado de recorde pessoal (PR) ao concluir série acima do histórico e timer padrão `Ciclo: 3:00` (execução + descanso, estilo Mi Band).
- **Verificações:** 196/196 testes aprovados (`npm test`), auditoria de segredos sem novos achados (apenas `tests/run.js:375` sintético pré-existente) e 4 prints reais inspecionados (`v36_login`, `v36_treinos`, `v36_corpo`, `v36_sessao`).

**Dieta v35 — Velocidade, Mapa 3D Nítido, Academia de Casa e Projeto PRO (v35, 2026-12-19)**
- **Abertura instantânea e sem travar no PC (`sw.js`, `index.html`, `js/db.js`):** precache do service worker reduzido ao núcleo mínimo (17 arquivos críticos) com gravação sob demanda no `fetch`, CSS versionado (`?v=35`) para impedir mistura de estilos antigos com scripts novos, `storage.persist()` não-bloqueante e timeout de segurança (3,5 s) no `abrirIDB()`.
- **Mapa 3D sem vazamento + ícones anatômicos (`js/mapa-muscular.js`, `css/treino.css`):** `mix-blend-mode: multiply` sobre preto puro (`feGaussianBlur` fino `1.2`) eliminando completamente o halo fora do corpo e destacando primário vs secundário com nitidez. Novo ícone circular anatômico em cada exercício (focado em Frente ou Costas com primário vermelho e secundário azul claro, 100% offline).
- **Academia de casa exata + Title Case (`js/exercicios.js`, `js/exercicios-midia.js`, `js/state.js`):** adicionados `Paralelas (Ênfase Peitoral)`, `Paralelas (Ênfase Tríceps)`, `Barra Fixa com Peso`, polia alta/baixa e cadeira extensora/flexora; anilhas padrão `[25, 20, 15, 10, 5, 3, 2, 1]` kg e barra 20 kg; removido ajuste manual de peso dos halteres (fixo 24 kg). Todos os 118 exercícios formatados em Title Case (`formatarNomeExercicio`). Novas rotinas padrão em 4 dias (`Costas e Bíceps`, `Peito e Tríceps`, `Perna`, `Ombro, Bíceps e Tríceps`).
- **Cancelar treino + sincronizar Hevy (`js/treino.js`, `js/views/treino.js`):** botão de cancelar/lixeira direto no topo da sessão ativa e botão `×` ao lado de `Continuar` na home. Sincronização automática das rotinas mais recentes ao importar CSV do Hevy + botão `Sincronizar do histórico` na seção `Rotinas`.
- **Projeto Integrado PRO (`js/projetos.js`, `js/views/projeto-ui.js`):** limite ampliado para 16 sub-regiões, 11 grupos musculares integrados (`Peitoral`, `Costas`, `Ombros`, `Bíceps`, `Tríceps`, `Antebraço`, `Quadríceps`, `Posteriores`, `Glúteos`, `Panturrilha`, `Core`) com toggle expansível `Fibras`, boneco 3D interativo em tempo real e cartão de resumo integrado (kcal/dia, proteína/dia e bônus de volume semanal nos focos).
- **Verificações:** 193/193 testes aprovados + 3 prints reais validando o mapa 3D com `multiply`, ícones anatômicos por exercício, botão cancelar no topo e prévia de rotina sem sobreposição de imagem.

**Dieta v34 — Halter, Velocidade, Login Google e Hevy Completo (v34, 2026-12-19)**
- **Ícone Halter (Opção 1):** monograma `D` substituído por halter diagonal branco com detalhe azul elétrico sobre fundo `#0A0C10` (`icon-192`, `icon-512` e `icon-maskable-512`).
- **Carregamento instantâneo (`sw.js`, `index.html`, `js/app.js`, `js/views/diario.js`):** precache do `sw.js` reduzido ao shell leve (`foods.json` e `porcoes.json` passam a ser cacheados sob demanda na 1ª consulta), `modulepreload` nos scripts centrais, removido preload ocioso de 2,9 MB na abertura e paralelizadas leituras iniciais do Diário em `Promise.all`.
- **Login Google com allowlist por hash (`js/auth.js`, `js/app.js`, `js/views/drive-ui.js`):** trava opcional via Google Identity Services comparando **somente hash SHA-256 com sal** (zero e-mails em texto puro no repo público), ativando automaticamente ao salvar o Client ID OAuth em Ajustes e liberando uso offline após o 1º login, com botão `Sair da conta`.
- **Mídia e instruções dos 115 exercícios (`js/exercicios-midia.js`):** mapeamento 115/115 verificado no `free-exercise-db` (domínio público via jsDelivr) com 2 quadros (`0.jpg`/`1.jpg`) + instruções numeradas em português.
- **Modalidades de treino e equipamentos (`js/exercicios.js`, `js/treino.js`, `js/views/treino.js`):** 3 modalidades prontas para uso pessoal e compartilhado — **Academia de casa**, **Academia completa** (com +20 exercícios de polias, cabos, máquinas guiadas e Smith) e **Halteres + peso corporal** (escolha de **1 ou 2 halteres** e **peso máximo por halter**, ex.: 24 kg, limitando a carga sugerida e filtrando exercícios estritamente bilaterais quando em modo 1 halter), além de ajuste fino por checkbox e importação opcional de rotinas prontas da modalidade.
- **Telas Hevy completas (`js/treino-pro.js`, `js/views/treino.js`, `css/treino.css`, `js/mapa-muscular.js`):** miniaturas circulares reais com fallback, prévia de rotina com tabela zebrada `SÉRIE | KG | REPS`, detalhe do exercício com palco animado (`||`/`▶`) e alternância `Demonstração | Músculos` (primário em vermelho, secundário em azul), filtro de período, estado vazio limpo, pílulas roláveis de métrica, cartão troféu `De todos os tempos`, tabela `Recordes de série` (melhor peso por nº de reps), histórico detalhado por treino com séries individuais e instruções numeradas.
- **Verificações:** 191/191 testes aprovados (incluindo auth por hash, cobertura 115/115 de mídia, modalidades/1-vs-2 halteres e recordes por repetição) + 5 prints reais inspecionados (com ajuste `object-fit: cover` / fundo escuro no palco).

**Dieta v33 — Visual Hevy OLED + Mapa Anatômico Real + 5 Abas (v33, 2026-12-19)**
- **Identidade & Ícone:** app renomeado para **Dieta** (`index.html`, `manifest.webmanifest`, `README.md`), novo ícone minimalista monograma `D` branco com arco circular azul elétrico `#1a8cff` sobre `#0d0f14` (`icon-192`, `icon-512` e `icon-maskable-512`).
- **Tema Hevy OLED (`css/app.css`, `js/cores.js`):** removido `css/kit-ui.css` e todos os tokens pastéis residuais; modo escuro preto puro (`#000000`) / carvão (`#121214`/`#1c1c1f`) / azul elétrico (`#1a8cff` para links/timers/abas e `#006ee0` com texto branco AA nos botões primários); modo claro nítido (`#f4f5f7`/`#ffffff`/`#0066dc`/`#475569`). Paletas vibrantes em `js/cores.js` preservando contraste AA.
- **5 Abas separadas + hub Corpo (`index.html`, `js/app.js`, `js/views/corpo.js`):** `Diário | Nutrição | Treino | Corpo | Ajustes`, barra inferior limpa sem pílula pálida, sub-abas underline (`.subtabs`). Novo hub `Corpo` agrupa `Evolução`, `Registros` e `Fotos & IA` sem quebrar atalhos legados (`#registros?aba=peso`).
- **Mapa Anatômico Real (`js/mapa-muscular.js`, `icons/corpo-anatomia.png`):** ilustração anatômica masculina realista frente/costas (900×783 grayscale sobre preto puro) com overlay SVG em `mix-blend-mode: screen` alinhado às fibras musculares, miniatura na sessão ativa e resumo por grupo muscular com indicação de sub-região mais fadigada.
- **Treino estilo Hevy (`js/views/treino.js`, `css/treino.css`, `js/treino-pro.js`):** sub-abas `Rotinas | Corpo | Histórico`, cards de rotina com botão azul largo, sessão ativa com cronômetro no topo, coluna `ANTERIOR`, pílulas `Descanso`/`Nota`, menu `⋮`, folha `Distribuição muscular` ao vivo e folha `Detalhe do exercício` (`Resumo | Histórico | Instruções`) com gráfico SVG escuro (`--acento`/`--acento-suave`). Lógica v29–v31 preservada integralmente.
- **Nutrição e Diário (`css/nutri.css`, `js/views/nutri.js`, `js/views/diario.js`, `js/views/projeto-ui.js`, `js/views/reg-fotos.js`):** sub-abas underline, cards OLED sem pastel, removido botão redundante `Nutri` no Diário.
- **Verificações:** 187 aprovados / 0 reprovados (contraste AA nos dois temas, sprite sem emoji, integridade de imports/exports e parity do `sw.js`); 6 prints reais claro/escuro inspecionados via Edge headless.

**Edição PRO — RP Hypertrophy + Hevy Pro + Strength Score + Cronometer Gold (v31, 2026-12-19)**
- **Treino PRO (`js/treino-pro.js`, `js/views/treino.js`, `css/treino.css`):**
  - **Mesociclo RP:** blocos de 3–6 semanas com RIR alvo progressivo (`3 → 2 → 1 → 0–1`), semana final de **Deload** automático (~50% séries e ~75% carga) e encerramento limpo ao concluir (sem ficar preso em deload).
  - **Autorregulação pós-exercício (RP):** feedback rápido (`Pump`, `Dor muscular`, `Articulação`, `Esforço`) ajustando séries automaticamente na semana seguinte (bloqueia aumento com dor articular leve).
  - **Hevy Pro:** **superséries (`A/B/C`)** com barras laterais coloridas, **notas fixadas por exercício** (ex.: ajuste do banco/rack) e **gráfico SVG histórico** (`1RM est.`, `Carga máx.`, `Volume`).
  - **Strength Score & Consistência:** pontuação geral 0–100 + níveis (*Iniciante → Elite*) nos 6 grandes levantamentos pela razão `1RM ÷ peso corporal`, e heatmap compacto de 12 semanas com sequência semanal.
  - Contraste reforçado e suporte completo a `@media (prefers-color-scheme: dark)` para o tema padrão do sistema.
- **Nutrição PRO (`js/nutri-plus.js`, `js/views/nutri.js`, `css/nutri.css`):**
  - **Medidores de Razões Clínicas (Cronometer Gold):** faixa visual com zona verde ótima para **Potássio:Sódio**, **Cálcio:Magnésio**, **Proteína/100 kcal** e **Fibra/1.000 kcal**.
  - **Oráculo de Nutrientes:** encontra alimentos naturais que cobrem **múltiplos déficits ao mesmo tempo** com menor custo calórico (filtrando temperos/desidratados), com botões `+ Lista` (sem duplicar despensa) e `100 g` (lançamento direto no Diário).
- Revisão cruzada concluída e todos os achados bloqueantes/médios corrigidos. Testes: 186 aprovados, 0 reprovados. Lint Kit UI v3: 0 achados altos.

**Ondas 3, 4 e 5 — Kit UI v3 global + Nutrição 2.0 + Projetos + Ponte Privada (v30, 2026-12-19)**
- **Coloração e Kit UI v3 global:** paleta base harmonizada em Sálvia pastel (`css/app.css`), fonte nativa do sistema, 6 paletas pastéis em `js/cores.js` sincronizando `data-palette` e validação hex contra CSS injection via backup.
- **Banco IndexedDB v3:** novas stores `pantry` (despensa) e `evaluations` (avaliações musculares), migração `2 -> 3` preservando todo o histórico.
- **Nutrição 2.0 (`#nutri`, `js/nutri-plus.js`, `js/views/nutri.js`, `css/nutri.css`):**
  - **Despensa & Geladeira:** controle rápido por categoria (`Tenho / Acabando / Acabou`), validade opcional, busca sem perder foco/acentos e cadastro em lote por foto da geladeira (IA).
  - **Chef:** sugestões instantâneas offline (0 tokens) combinando itens da despensa para o saldo do dia + **Chef IA** com preparo e justificativa nutricional + lançamento em 1 toque no Diário.
  - **Saúde / Nutricionista (7d e 30d):** qualidade média, razão potássio/sódio, fibra por 1.000 kcal, % de refeições na meta proteica, hidratação, mapa dos 12 micronutrientes vs DRI (protegido contra falsos déficits em baixa cobertura), dicas educativas e revisão completa por IA.
  - **Compras inteligentes:** une o que está acabando na despensa com alimentos TACO de alta densidade para cobrir os déficits reais da semana, cópia para WhatsApp e botão "Comprei".
- **Foto do Prato 2.0 (`js/views/foto-ia.js`):** cobertura TACO/TBCA, faixa estimada de incerteza (±10/20/30%) e memória de porções habituais (média móvel exponencial).
- **Projetos Integrados (`js/projetos.js`, `js/views/projeto-ui.js`):** Bulking, Cutting, Recomposição e Manutenção com faixa clicável no Diário e no Treino, ajuste opcional de metas preservando histórico e sincronia automática (finalizar treino marca dia de treino no Diário; prioridades do projeto sobem no Radar do Treino).
- **Avaliação Muscular por Foto (`js/views/reg-fotos.js`):** análise cruzada com peso, dobras e fase atual, histórico salvo em `evaluations`, consentimento transparente antes de envio externo e aplicação em 1 toque das prioridades ao Projeto & Treino.
- **Ponte Privada de IA (`scripts/ponte-ia.mjs` + Ajustes › IA):** micro-servidor local Node.js (zero dependências) para usar `agy`/`claude` via Tailscale Serve (HTTPS) com suas cotas pessoais; hardening com `timingSafeEqual`, CORS estrito, prompt via stdin, restrição de ferramentas na CLI e limpeza garantida de arquivos temporários.
- Revisão cruzada concluída e todos os achados bloqueantes/médios corrigidos. Testes: 182 aprovados, 0 reprovados. Lint Kit UI v3: 0 achados.

**Ondas 1 e 2 — Kit UI v3 + Aba Treino completa (v29, 2026-12-19)**
- Kit UI v3 integrado (`css/kit-ui.css`, `data-palette="salvia"`, `data-theme` sincronizado nos modos claro/escuro), mantendo as cores verde pastel atuais do app e blindando seletores compartilhados em `css/app.css`.
- Navegação inferior atualizada para 5 destinos com rótulo (`Diário`, `Treino`, `Registros`, `Progresso`, `Ajustes`); no Diário, acesso em 1 toque por `+ Registrar alimento` e botão `Ações` (folha rápida com scanner, foto, voz, adição rápida, água, peso, plano e restaurante).
- Banco IndexedDB migrado de v1 para v2 (stores `workouts` e `routines`), com proteção `onversionchange`, recusa de fallback vazio se bloqueado por outra aba e compatibilidade retroativa com backups v1.
- Nova aba **Treino** (`js/exercicios.js`, `js/treino.js`, `js/mapa-muscular.js`, `js/views/treino.js`, `css/treino.css`):
  - Catálogo em pt-BR (LPO, compostos e isoladores de academia em casa) mapeado para 28 sub-regiões anatômicas com pesos biomecânicos e faixas MEV/MAV/MRV.
  - Mapa corporal SVG interativo (frente/costas) em tons pastéis mostrando recuperação, fadiga e sub-regiões abaixo da meta semanal.
  - Radar de musculatura negligenciada e gerador inteligente de treino compatível com os equipamentos de casa.
  - Registro diário estilo Hevy (persistência automática em `localStorage`, cronômetro, séries `A/1..N/F/D`, RIR, histórico da última vez, progressão dupla, timer de descanso fixo, calculadora de anilhas por lado e resumo com PRs de 1RM).
  - Fichas padrão gravadas na inicialização (edição/criação sem perder as demais) e importador de CSV do Hevy (com suporte a aspas multilinhas, lbs→kg, equipamento no alias e ID determinístico).
- Integração leve no `Progresso` (bloco compacto "Treino na semana" com link direto para `#treino`).
- Revisão cruzada concluída e todos os achados bloqueantes/médios corrigidos. Testes: 176 aprovados, 0 reprovados. Lint Kit UI v3: 0 achados altos.

**TBCA completa (v28, 2026-10-10)**
- `dados/tbca_completa.jsonl` (5.668 alimentos, JSON por linha, enviado pelo Artur) lido por `importar_alimentos.py`: macros, sódio e os mesmos micronutrientes da TACO; ids `tbca-<código>`.
- Base: 6.186 itens. 79 nomes repetidos: 52 da TACO trocados pela TBCA **mantendo o id `taco-N`** (campo `tbca` = código), 27 repetidos dentro da TBCA.
- Busca: TBCA uma faixa abaixo da TACO (PESO_TBCA), lista de ingredientes entre parênteses fora do índice, tolerância a erro na TBCA só com a 1ª letra certa. Busca ≤ 12 ms, índice 14 ms, Diário 621 ms (CPU 4×).
- "Mais ricos" sugere só TACO (+ o que já come); pares cru/cozido preferem a TACO. Interpretador: "ovos mexidos" → ovo mexido (TBCA), "brigadeiro" agora reconhecido.
- Testes: 167 aprovados; fluxos OK.

**Roteiro 2.0 (ROTEIRO-2.md; dois por vez, parar ao fim de cada um):**
- [x] Pacote 10 — Sistema de design 2.0 (v19)
- [x] Pacote 11 — Diário redesenhado (v20)
- [x] Pacote 12 — Registro ultrarrápido sem gastar tokens (v21)
- [x] Pacote 13 — Planejamento, receitas e lista de compras (v24)
- [x] Pacote 14 — Inteligência prática (v23)
- [x] Pacote 15 — Atalhos e extras do Android (v26)
- [x] Pacote 16 — Qualidade de produto profissional (v27)

**Pacote 16 (v27, 2026-10-09)**
- Onboarding 2.0 (views/boas-vindas.js): uma pergunta por tela com barra de progresso e explicação de cada cálculo (Mifflin-St Jeor, fator de atividade, 7700 kcal/kg); tela final com meta, TMB/TDEE/ajuste, macros iniciais e gráfico de projeção até o peso-alvo (que vira o alvo do Progresso). "Restaurar backup" na 1ª tela. O formulário antigo ficou para editar o perfil.
- Acessibilidade: auditoria (scripts/auditar_a11y.mjs) em 7 telas + 5 folhas — 426 controles, 0 sem nome para o TalkBack, 0 alvos < 44 px (compactos com área de toque ampliada a 48 px, estilo Material 3); escala de fonte (P10) e reduzir movimento mantidos.
- Desempenho (scripts/medir_desempenho.mjs): Diário pronto em ~450 ms com CPU 4× mais lenta; JS inicial 92 KB gzip (orçamento 120; antes 132) com carregamento sob demanda no Diário; busca ≤ 1,5 ms/consulta e índice 0,5 ms (Web Worker desnecessário: limite do roteiro era 50 ms); imagens com decoding="async"/lazy e miniaturas na grade de fotos corporais.
- Testes de fluxo (scripts/fluxos.mjs, Edge via playwright-core): onboarding → lançar → editar → apagar/desfazer → exportar backup → restaurar → restaurar cópia automática: 7/7. Testes visuais: scripts/capturas.mjs + comparar_capturas.mjs agora lista % de pixels alterados e mudança de altura por tela/tema.
- Integridade: cópia automática local por dia (js/instantaneos.js, banco IndexedDB separado, últimas 7, sem fotos, não conta como backup); Ajustes › Cópias automáticas lista e restaura com confirmação.
- Sobre/licenças: TACO, Open Food Facts (ODbL), Lucide (ISC), fonte do sistema.
- Testes: 165 aprovados. Contraste AA: 84 telas, 0 reprovações.

**Limitações (fim do roteiro 2.0)**
- Sem Health Connect/balança (fora de escopo por decisão do Artur); backup no Drive aguarda o ID OAuth.
- Interpretador e busca dependem de nomes da TACO: pratos prontos (pizza, lasanha, salgados) quase não existem na tabela — viram "não reconhecido" (Buscar/IA) ou Meus alimentos/rótulo.
- Fator cru/cozido e nota de saúde são aproximações declaradas; check-in e padrões precisam de 2–4 semanas de registros e pesagens.
- Compartilhar para o app, atalhos e NFC dependem do WebAPK renovado (até ~1 dia) e do Android; "Falar" usa o serviço de voz do Google (internet). Correção do "Falar" (v22) não foi reproduzida em emulador: aguarda confirmação no S23+.
- Restaurante, receita por link e foto do prato precisam de IA (Chrome Nano ou Gemini na cota gratuita).

**3 próximas ideias**
1. Lembrete opcional e local (sem servidor) de pesagem/registro via Periodic Background Sync ou notificação agendada, desligado por padrão.
2. Base de pratos brasileiros prontos (PF, feijoada, lasanha, coxinha) montada como receitas-padrão a partir de ingredientes TACO, marcadas como estimativa — aumentaria o acerto do interpretador e da busca.
3. Exportar para o nutricionista um relatório semanal automático (PDF/imagem) com check-ins, padrões e qualidade do dia, compartilhado com 1 toque.

**Pacote 15 (v26, 2026-10-09)**
- Atalhos do ícone revistos: Falar (novo), Foto do prato, Código, Peso; depois Água +250 mL e Adicionar (o Android mostra ~4; extras podem não aparecer). Ícones novos (microfone e gota) no gerador.
- Endereços para Modos e Rotinas da Samsung / atalhos: Ajustes › Atalhos, rotinas e jejum lista e copia #adicionar?falar=1, #diario?acao=agua&ml=250|500, peso, foto, código, adição rápida, restaurante, planejar e lista de compras.
- Etiqueta NFC (experimental, só aparece com Web NFC): grava na etiqueta o endereço escolhido (ex.: Água +500 mL).
- Jejum intermitente (opcional, desligado por padrão): bloco no Diário com o tempo desde o último lançamento com horário, meta (12–20 h), hora em que a meta fecha e as últimas 7 noites; sem notificações (js/jejum.js).
- Drive: segue pendente do ID OAuth (passo a passo no README). Fora de escopo por decisão do Artur: balança Bluetooth e dados de saúde.
- Testes: 162 aprovados. Conferido no Edge: cartão de atalhos, água por endereço (+500 mL com desfazer) e bloco de jejum; sem erros.

**Ajuste v25 (pedido do Artur): "O que comer agora" saudável**
- Nota de saúde por alimento (inteligencia.saudeAlimento, heurística declarada): grupo da TACO + proteína e fibra por 100 kcal − sódio alto, gordura dominante, fritura e embutidos; doces, refrigerantes, salgadinhos e álcool = guloseima.
- Candidatos = o que você come na refeição + básicos nutritivos da TACO por tipo de refeição (leve: frutas, iogurte, ovos, aveia, pão integral, queijo minas, castanhas; prato: arroz, feijão, lentilha, frango, patinho, salmão, sardinha, verduras e legumes).
- Sugestões: as primeiras só com alimentos não guloseima, ranqueadas por ajuste aos macros + nota de saúde; no máximo 1 "um agrado" e só se você costuma comer doce. Cartão do Diário mostra a mais nutritiva; o planejador ("Montar a semana") usa a mesma regra, sem agrados.

**Pacote 13 (v24, 2026-10-09)**
- Planejar semana (#plano; Diário › "Planejar a semana" e "+" › Planejar/Lista de compras): grade seg→dom × refeições, totais planejado+comido × meta do dia (dia da semana e treino), "+" por refeição com refeições salvas, receitas ou busca (entra como planejado), toque abre o dia no Diário, limpar planejados com desfazer.
- Montar a semana sem IA (js/planejamento.js › montarSemana): só refeições vazias, a partir de hoje/amanhã; refeição salva que cabe no alvo (±25%) primeiro, senão combinações dos alimentos habituais (otimizador do inteligencia.js) batendo kcal e proteína da parcela da refeição; variedade = no máximo N repetições por refeição.
- Lista de compras: soma o planejado da semana (a partir de hoje), receitas viram ingredientes proporcionais, pronto → cru pelo par cru/cozido da TACO (≈), agrupada pelos grupos da TACO, marcar comprados (guardado) e compartilhar/copiar como texto (WhatsApp).
- Receitas 2.0: importar de texto colado (interpretador local; prefere o ingrediente cru e marca "confira" no ambíguo; lê nome e "rende N porções") ou de link (Gemini com a ferramenta de URL; sem chave pede o texto); peso pronto estimado pelo par cru/cozido com botão "Usar"; Escalar (×0,5/1,5/2/3) e Duplicar; foto da receita.
- Comer fora (views/restaurante.js; "+" › Restaurante e imagem compartilhada): foto do cardápio → IA lista pratos inteiros (estimativa) → o app ranqueia no aparelho pelo que falta para a refeição e lança como Adição rápida marcada "Restaurante (estimativa IA)".
- Testes: 158 aprovados. Contraste: 84 telas, 0 reprovações. Conferido no Edge (Playwright, Gemini simulado): montar semana (14 refeições), lista de compras, restaurante e importação de receita; sem erros no console.

**Pacote 14 (v23, 2026-10-09)**
- Check-in semanal (js/checkin.js + views/checkin-ui.js): a partir de segunda, com dados suficientes, o Diário mostra gasto estimado, tendência e ritmo real × planejado e a meta proposta; Aceitar / Ajustar (stepper) / Manter, com desfazer; histórico em Progresso › Check-ins semanais. Texto local (só números, sem julgar aderência).
- Padrões (js/padroes.js): fins de semana × dias úteis, proteína do café < 0,4 g/kg, sódio por etiqueta, aderência × café antes das 9 h; até 2 por vez, cada um com o número e "Não mostrar este tipo".
- Lacuna de micronutrientes (js/nutricao.js): o mais abaixo da DRI no período → alimentos da TACO mais ricos por 100 kcal (os que você já come primeiro; sem cru exceto frutas/verduras; variados); toque busca o alimento.
- Qualidade do dia (heurística declarada): proteína, fibra, sódio e cobertura de micronutrientes × metas → nota 0–100 e faixa (baixa/média/boa/ótima) nos Detalhes do dia e na página 3 do resumo.
- Pergunte ao app (js/perguntas.js): interpretador local de perguntas ("proteína no jantar nas últimas 2 semanas", "maior sódio do mês"); sem entender e com IA disponível, a IA só converte a pergunta em consulta JSON; a conta roda no aparelho. Perguntas prontas em chips.
- Foto do prato 2.0: até 3 fotos/ângulos, referência de escala (prato de 26 cm / talher), confiança por item e ingredientes ocultos prováveis (óleo, molho, açúcar) como sugestões desmarcadas.
- Código não encontrado → foto do rótulo automaticamente (salva com o código; opção de digitar).
- Testes: 154 aprovados. Contraste: 84 telas, 0 reprovações. Conferido no Edge (Playwright) com 6 semanas simuladas: check-in (aceitar e desfazer), padrões, pergunta, lacuna e qualidade; sem erros no console.

**Pacote 12 (v21, 2026-10-09)**
- Interpretador local (js/frase.js, sem IA): números por extenso ("duzentos e cinquenta", "um e meio", "meia", "um quarto"), frações (½, 1/2, 1,5), g/kg/mL/litro, medidas caseiras (colher, xícara, concha, escumadeira, fatia, unidade, prato, lata…), separadores "e", vírgula, "+", "mais" e "com" (exceto quando o alimento tem "com" no nome, ex.: tapioca com manteiga). Gramas só de porções conhecidas, g/mL ditos ou da última quantidade; medida desconhecida → item "incerto" com as porções em chips. Teste com 46 frases reais.
- Folha "Falar ou escrever" (views/frase-ui.js): interpreta enquanto digita/fala (ditado), chips "Qual destes?" (a escolha fica lembrada), ± por item, trecho não reconhecido → Buscar ou Estimar com IA (só aí a IA entra). Entradas: Adicionar › Falar ou escrever, "+" › Falar (#adicionar?falar=1), menu ⋯ da refeição, busca com cara de frase ("Lançar como frase"), texto compartilhado.
- Busca: sinônimos regionais (porcoes.json › sinonimos: aipim/macaxeira, bergamota/mexerica, jerimum, cacetinho, mussarela, coca…), plural, erro de 1–2 letras (2ª passada), palavra inteira e 1ª palavra valem mais, ranqueamento por frequência + recência + horário (inteligencia.pesosBusca, 60 dias) e escolha anterior para a mesma busca (cru × cozido lembrado, config.escolhas). Resultado em 2 linhas: porção usual · kcal · P/C/G.
- Quantidade: teclado numérico próprio (o do Android não abre; teclado físico também funciona), atalhos ½ · 1 · 1½ · 2 porções, visor grande e prévia "Depois disto: faltam X kcal · Y g de proteína".
- Cesta: "Vários de uma vez" ou segurar um resultado → marcar vários → uma folha com quantidade de cada → Lançar todos.
- Planejados: chave "Planejado" na quantidade (ligada em datas futuras); aparência listrada, não somam nem marcam o dia; botão ✓ "comi" confirma com o horário. Copiar refeição ou dia inteiro para um intervalo de datas (dias da semana escolhidos, como planejado), com desfazer de todos os dias.
- Compartilhar para o app (Web Share Target, verificado na documentação do Chrome): manifest › share_target POST → sw.js guarda no cache "compartilhado" → #compartilhado pergunta: foto do prato, print de pedido, cardápio, rótulo ou receita (imagem) ou abre a frase (texto). Plano B: "Colar imagem copiada" nas folhas de foto, rótulo e cardápio.
- Testes: 149 aprovados. Contraste: 84 telas, 0 reprovações. Conferido no Edge (Playwright): busca com erro, frase, teclado e prévia, cesta, compartilhar texto/imagem via service worker, cópia para 5 dias e confirmação de planejado; sem erros no console.

**Pacote 11 (v20, 2026-10-09)**
- Cartão-herói em 3 páginas (deslizar, pontos, última lembrada; altura acompanha a página): Calorias (anel atual) · Macros em anéis (proteína grande, "faltam X g") · Fibra, sódio e os 3 micronutrientes mais longe da referência. Toque abre Detalhes do dia.
- Refeições compactas: cabeçalho com nome, kcal (toque recolhe/expande, lembrado), "+" e ⋯; mini-barra P/C/G; refeições vazias seguidas viram linhas de um cartão (ícone, nome, chips "Ontem"/"De sempre", "+"). Código de barras saiu das refeições (fica no ⋯, no "+" e na busca). Toque no nome de refeição vazia abre o ⋯ (com "Painel da refeição").
- Linha do tempo (alternável, lembrado): itens por horário; itens novos guardam `ts`; antigos/copiados usam o horário padrão da refeição.
- "+" central: toque = buscar; segurar 450 ms ou arrastar para cima = folha Buscar · Código · Foto · Falar · Adição rápida · Água · Peso (endereços #diario?acao=rapida|agua[&ml=N], #adicionar?falar=1).
- Faixa da semana com ponto verde/âmbar/azul pela aderência (dias passados). "O que comer agora" vira cartão com a 1ª sugestão e Lançar; "Ver mais" abre a folha.
- Texto de ajuda do rodapé removido; dicas únicas em balão (ui.talvezDica). Animações: item novo entra deslizando, refeição recolhe, anéis dos macros enchem (reduzir movimento respeitado).
- "Copiar o dia anterior" só aparece com o dia vazio (continua por refeição no ⋯ e no chip "Ontem").
- Dia com 1 refeição: ~1.400 px (≈ 1,65 tela de 844 px; antes ≈ 2,1). Recorrente: "+" da refeição → "+" do alimento em Recentes = 2 toques.
- Testes: 140 aprovados. Contraste: 84 telas, 0 reprovações. Conferido no Edge (Playwright): páginas, linha do tempo, recolher, folha do "+" e Água; sem erros no console.

**Pacote 10 (v19, 2026-10-09)**
- DESIGN.md: tokens (tipografia 12–40 rem, grade 4 px, raios 8/12/18/28/pílula, elevação 1–3, movimento 120/200/320 ms + curvas, camada de estado 8/12%) e componentes; tabela emoji → ícone.
- Ícones: sprite único icons/sprite.svg (58 ícones Lucide, ISC, 12,8 KB) gerado por scripts/gerar_sprite.mjs só com os usados; helper ic() em js/icones.js; barra inferior, refeições, Ajustes e todas as telas migradas. Zero emoji de interface (teste falha se aparecer; etiquetas do dia agora têm ícone).
- Componentes: botões preenchido/tonal/contorno/texto com camada de estado (desabilitado sem opacidade), chips com ícone, segmentado em pílula, linha de lista (ui.linhaLista), diálogo próprio (ui.confirmar substitui os 16 window.confirm), aviso reposicionado acima do "+" e escuro no tema escuro, esqueleto ao abrir tela lenta (> 150 ms), chave liga/desliga, fileira de atalhos com degradê indicando rolagem.
- Ajustes › Aparência: tamanho do texto 85%–130% (variável raiz, aplicado antes de pintar). Sobre cita Lucide.
- Ferramentas (só desenvolvimento, devDependencies): scripts/capturas.mjs (5 telas × 2 temas, 390 px, dados de tests/semente.js), scripts/comparar_capturas.mjs, scripts/auditar_contraste.mjs (84 telas: 2 temas × 7 paletas × 6 telas, 0 reprovações), scripts/servidor.mjs.
- Testes: 137 aprovados. Conferido no navegador: ícones, aviso, diálogo (Playwright), sem erros no console.

**Roteiro aprovado pelo Artur (fazer TODOS, um pacote por vez):**
- [x] Pacote 1 — Progresso profissional (v10)
- [x] Pacote 2 — Registrar mais rápido (v11): refeições salvas, sugestões pelo horário, dia de treino × descanso, notas/etiquetas do dia, proteína por refeição
- [x] Pacote 3 — IA (v11): foto ligada à TACO (IA só identifica e pesa), foto do rótulo → Meus alimentos, lançar por texto livre
- [x] Pacote 4 (v12) — Relatório PDF para nutricionista, exportar diário CSV, micronutrientes da TACO, fotos de progresso corporal (antes/depois), polimento visual
- [x] Pacote 5 (v13) — telas organizáveis, cores editáveis, Detalhes do dia novo, painel da refeição, mL, ícone novo
- [x] Pacote 6 (v14) — correções e robustez
- [x] Pacote 7 (v15) — inteligência sem custo (o que comer agora, chips de 1 toque, lançamento suspeito, ditado por voz)
- [x] Pacote 8 (v16) — IA gratuita (coach semanal, foto de cardápio/receita, Gemini Nano, limite diário visível)
- [x] Pacote 9 (v17) — acabamento (contraste AA, deslizar dias, anel animado, estados vazios, vibração, tour); Drive aguarda o ID OAuth
- [ ] Backup no Google Drive: ADIADO pelo Artur; passo a passo no README (falta o ID do cliente OAuth)

**Ícone (v18, 2026-10-09)** — a pedido do Artur, volta ao anel clássico (antigo) refinado (opção A entre 4): arco verde ~74% mais grosso, ponto claro na ponta, fundo verde quase preto; maskable com o anel em tamanho cheio dentro da zona segura; atalhos com o mesmo fundo. Gerado por scripts/gerar_icones.mjs.

**Pacote 9 (v17, 2026-10-09)**
- Contraste WCAG AA: auditoria automática no navegador (todo texto visível × fundo efetivo) em Diário, Adicionar, Registros, Progresso, Ajustes, Metas e nas folhas (Detalhes, painel, quantidade, O que comer agora, Organizar), temas claro/escuro e as 7 paletas. Corrigido: dias "abaixo" do calendário no claro (--agua-forte, 3,9 → ≥ 4,5) e "Apagar" ao deslizar no escuro (texto var(--bg), 2,4 → 8). Teste novo confere os pares de tokens dos dois temas.
- Diário: deslizar fora dos itens troca o dia (← amanhã / → ontem, com animação); número e arco do anel animam do valor anterior (só no mesmo dia; sem animação se a página está oculta ou o sistema pede menos movimento); estado vazio ilustrado no dia sem itens.
- Estados vazios com ilustração SVG (js/vazio.js): Adicionar (Recentes/Favoritos/Meus/Receitas), Progresso sem dados, Peso sem registros.
- Vibração leve central (ui.vibrar): avisos com "Desfazer", trocar de dia, chips, lançamentos; desligável em Ajustes › Toque e ajuda.
- Tour de 3 telas no primeiro uso (views/tour.js: Organizar, Detalhes do dia, painel da refeição; deslizar ou Próximo); "Rever o tour do app" em Ajustes.
- Testes: 132 aprovados. Conferido no navegador (375 px): tour, troca de dia por gesto, anel, estados vazios, Ajustes; sem erros.

**Pacote 8 (v16, 2026-10-09)**
- Motores de IA (js/ia.js): IA embutida do Chrome (Prompt API/Gemini Nano, js/ia-local.js) primeiro, se já estiver "available" (offline, sem cota; falhou → Gemini); senão Gemini com a chave; senão a função some (coach e atalho de cardápio) ou pede a chave (foto/texto/rótulo, como antes).
- Limite diário do app (js/ia-cota.js): padrão 20 chamadas ao Gemini por dia (editável em Ajustes › IA, 1–500), contado só em respostas OK; "Gemini: N de L chamadas restantes hoje" no topo das folhas de IA, no coach e em Ajustes. Esgotado → mensagem clara, nada trava.
- Coach da semana (js/coach.js + bloco "coach" no Progresso, segue a semana do relatório): só números agregados (médias × metas, g/kg, aderência, tendência/variação de peso, objetivo/ritmo, semana anterior, contagem de etiquetas; nada de alimentos, notas ou nome) → 3 observações + 1 ação; resposta guardada no kv "coach" (12 semanas), uma chamada por semana, só depois do domingo.
- Foto de cardápio/receita (folhaCardapioIA; atalho "📋 Cardápio/receita" no Adicionar e no menu ⋯ da refeição): cardápio → revisão igual à foto do prato (TACO/IA, gramas editáveis) → lança; receita → cria receita com os ingredientes ligados à TACO/Meus alimentos (porções lidas de "rende N porções") e abre o editor.
- Testes: 130 aprovados. Conferido no navegador (375 px) com Gemini simulado: coach (payload só agregado, cota contada), receita por foto, limite esgotado; sem erros no console.

**Pacote 7 (v15, 2026-10-09)**
- "🍽 O que comer agora" (bloco novo do Diário, só hoje e com ≥ 50 kcal restantes): alvo = parte do restante para a próxima refeição vazia (parcela distRef entre as vazias) ou "Restante do dia"; 3 combinações (gulosa, 1–3 alimentos, porções entre 0,5× e 2× a sua quantidade típica, passo 5 g) com os alimentos frequentes da refeição (30 dias) + favoritos; botão Lançar com desfazer. Lógica pura em js/inteligencia.js; folha em views/sugestao.js.
- Chips de 1 toque nas refeições vazias: "↺ Repetir de ontem (N)" e "⭐ Seu … de sempre (N)" (alimentos em ≥ 40% dos dias com a refeição, mín. 3 dias; some se for igual a ontem).
- Lançamento suspeito: folha de quantidade e Adição rápida pedem 2º toque ("Lançar mesmo assim") para gordura quase pura > 60 g, > 2000 kcal, > 1500 g, > 4× seus gramas usuais ou kcal > 2,5× o seu p95 (≥ 20 itens).
- Ditado: botão 🎤 Ditar no "Descrever o que comeu" (Web Speech API, pt-BR; precisa de internet no Chrome).
- Testes: 125 aprovados. Conferido no navegador (375 px), sem erros no console.

**Pacote 6 (v14, 2026-10-09)**
- navegar() zera onclick/oninput/onchange/onkeydown/onsubmit/onpointer* de #tela antes de cada tela (handler da tela anterior não vaza mais para Registros etc.).
- Alimento sem kcal na fonte (leite integral taco-458 e desnatado UHT taco-457): "⚠ sem dados na TACO" na busca; na quantidade, aviso + "Criar pelo rótulo" (só o nome é aproveitado). Nada inventado.
- Densidade mL→g: campo `densidade` do alimento ou porcoes.json › densidades (leite 1,03; azeite/óleo 0,92; mel 1,42; FAO/INFOODS v2.0); senão 1 g/mL. Quantidade mostra "200 mL (206 g)".
- progresso.js: uma leitura só do diário. Lógica pura do layout em js/layout-ordem.js; ehLiquido/densidadeDe em foods.js.
- Testes: 119 aprovados. Conferido no navegador (375 px), sem erros no console.

**Pacote 5 (v13, 2026-10-09)**
- Telas organizáveis (js/layout.js): Diário, Adicionar (abas e atalhos), Registros (abas) e Progresso têm blocos `data-bloco`; "⇅ Organizar" no fim de cada tela e em Ajustes › Organizar telas: segurar e arrastar (ou ▲▼) e chave para esconder sem apagar. PDF do Progresso agora é o último bloco por padrão.
- Cores (js/cores.js): cor principal (7 paletas + seletor livre) gera toda a paleta clara/escura; uma cor fixa por macro (padrão: proteína verde-escuro, carboidrato amarelo-claro, gordura laranja, tons pastel) e água; aplicadas antes de pintar (localStorage `coresCss`).
- Detalhes do dia (views/detalhe-dia.js): Meta/Consumido/Restante com "kcal", rosca de % das calorias por macro × meta, cartões por nutriente (toque → origem por refeição + alimentos que mais contribuíram), calorias por refeição em barras empilhadas, micronutrientes.
- Painel da refeição (toque no nome da refeição): rosca de macros, consumido × sugerido para a refeição (parcela do dia editável) e itens com barra de macros.
- Quantidade: modo mL (1 mL ≈ 1 g; bebidas abrem em mL), número selecionado ao focar qualquer campo numérico (digitar substitui).
- Diário: gramas e macros sem casas decimais na exibição; água sem "🔥 dias seguidos".
- Ícone: anel em 3 segmentos (cores dos macros) + folha (substituído na v18 pelo anel clássico); gerador portado para Node (scripts/gerar_icones.mjs; o .py foi removido).
- Testes: 113 aprovados. Conferido no navegador (375 px): Diário, Detalhes, origem da proteína, painel da refeição, organizar (arrastar e esconder), paleta azul; sem erros no console.

**Pacote 4 + ajustes (v12)**
- Relatório PDF (views/relatorio-pdf.js): página de impressão A4 com perfil, metas, médias × meta, aderência, peso/tendência/gráfico, gasto real, dobras, circunferências, top alimentos, micronutrientes e anotações; botão no Progresso; "Salvar como PDF" do Chrome.
- CSV do diário (js/exportar.js): itens e totais por dia, em Ajustes.
- Micronutrientes da TACO: importador lê colesterol, Ca, Mg (pág. a) e P, Fe, K, Zn, vit. A (RAE ou retinol), B1, B2, B6, niacina, vit. C (pág. b) → food.mic (585 alimentos); snapshot no item; tabela no detalhe do dia e média no Progresso, com DRI (js/micros.js).
- Fotos de progresso corporal: aba Registros › Fotos (frente/lado/costas), antes × depois com controle deslizante.
- Polimento: transição entre telas.
- Leitor de código: 1920×1080, foco contínuo + toque para focar, zoom inicial 2× com controle, alterna quadro inteiro e faixa central ampliada, aceita EAN/UPC na 1ª leitura se o dígito verificador confere, formato ITF.
- Rótulo: formulário mostra os valores pela porção da tabela (ex.: 28 g); prompt pede a coluna da porção.
- Quantidade: botões −10/−1/+1/+10 g e "porção" de 1 grama sempre disponível (passo de 1).
- Testes: 110 aprovados.

**Pacotes 2 e 3 (v11)**
- Refeições salvas (views/salvas.js, config.refeicoesSalvas); sugestões "Você costuma comer no …" no Adicionar (últimos 30 dias, frequência ≥ 2); dia de treino (etiqueta 'treino' + metas.treinoExtra em carboidratos, no histórico); nota e etiquetas do dia (calendário com ponto, relatório semanal); proteína por refeição (✓ no diário ≥ 0,4 g/kg; seção no Progresso).
- IA: nome no estilo TACO → correspondência na base (foods.correspondencias); TACO vira item normal, sem correspondência vira Adição rápida; peso editável na revisão; "Descrever o que comeu" (texto/voz do teclado); "Ler rótulo" → Meus alimentos (por porção convertido a 100 g).
- Testes: 106 aprovados. Testado no navegador com Gemini simulado.

**Pacote 1 (v10)**
- Progresso: 6 indicadores com comparação com o período anterior; peso com tendência (EMA 0,1, Hacker's Diet), ritmo real × planejado, peso-alvo com barra e projeção de data; gasto real (TDEE adaptativo, 28 dias, confiança) com meta sugerida e botão "Aplicar" (com desfazer); calendário mensal de aderência (toque abre o dia); relatório semanal navegável + imagem para compartilhar (relatorio-img.js); médias × meta em barras + g/kg de proteína; de onde vêm as calorias (por refeição, top 10 kcal/proteína); composição corporal (massa magra × gorda empilhadas + resumo); circunferências com diferença no período.
- Gráficos: arrastar o dedo mostra valores (cursor), linha do alvo, gráfico empilhado.
- Atalho do ícone "Foto do prato" (#adicionar?foto=1, icons/atalho-foto.png).
- Testes: 99 aprovados. Testado no navegador com 6 semanas de dados simulados.

**Melhorias (2026-10-08, v8)**
- Backup no Google Drive (js/drive.js, views/drive-ui.js): GIS token client, escopo drive.file, arquivo único sobrescrito; envio automático com token válido (ao abrir/sair) e aviso "☁️ tocar para enviar" no Diário após 20 h com novidades; restaurar em Ajustes e na tela de boas-vindas. **Depende do Artur:** criar o ID do cliente OAuth (README) e mandar para fixar em `CLIENT_ID_PADRAO`.
- Estimativa por foto (js/ia.js, views/foto-ia.js): Gemini (cota gratuita, chave do Artur no localStorage), JSON com esquema, revisão editável, lança cada alimento como Adição rápida (fonte "Foto (IA)"), guarda a foto na refeição, desfazer. Entradas: menu ⋯ da refeição e botão "Por foto" no Adicionar.
- Testes: 90 aprovados. Fluxo da foto testado com resposta simulada; Drive real ainda não testado (falta o ID do cliente).

**Etapa 6 (acabamento)**
- Visual novo: tokens refinados (claro/escuro), cartões, barra inferior com botão central "+", pílula no item ativo, folhas com animação e alça, toasts, campos com foco destacado, títulos à esquerda.
- Diário: faixa da semana com ponto nos dias registrados, anel em gradiente, linha Meta − Consumido = Restante, cartão de água com "+ copo", 🔥 dias seguidos, ícones por refeição, deslizar item para apagar (com desfazer).
- Adicionar: escolha da refeição no topo, lupa, "+" para lançar com um toque a última quantidade, busca limpa ao voltar.
- Ajustes em lista com ícones; Progresso com indicadores (dias seguidos, % na meta, variação de peso).
- Open Food Facts: busca por nome corrigida (servidor br.*; world.* dava 503 e o novo search não libera CORS); fallback entre servidores.
- Atalhos do ícone com ícones próprios; ícones com antialiasing.
- Robustez: dia muda sozinho se o app ficar aberto após meia-noite; base pré-carregada; dia vazio é removido do banco; refeição sugerida pelo horário ao abrir pela barra.
- README.md. Testes: 86 aprovados.
**Publicado:** https://arturaragao.github.io/app-calorias/ (push automático; o celular se atualiza sozinho).

## Pronto
**Etapa 1** — PWA, temas, TACO 597/597 (`scripts/importar_alimentos.py`), busca, diário com anel e macros, detalhe com fibra/sódio, metas %/g/g·kg e por dia da semana, onboarding, refeições editáveis, IndexedDB + migração.

**Etapa 2**
- Meus alimentos: criar/editar/excluir, campo fonte, valores digitados por qualquer porção (convertidos para 100 g), porção padrão, código de barras opcional; "Duplicar e editar" de alimento da base. Aviso (sem bloqueio) se kcal ≠ 4P+4C+9G.
- Receitas: ingredientes em gramas, nº de porções, peso final pronto opcional; lança por porção, receita inteira ou grama.
- Abas Recentes / Favoritos / Meus / Receitas; busca inclui tudo, Meus/Receitas/Recentes primeiro. Favoritar na tela de quantidade.
- Importar CSV (Configurações): arquivo ou colar, pré-visualização, erros, duplicatas (ignoradas por padrão), modelo para baixar.
- Diário: menu ⋯ por refeição → Adição rápida, Copiar de ontem, Fotos; botão "Copiar o dia anterior inteiro"; desfazer em tudo.
- Foto da refeição: câmera/galeria, comprimida para ≤1280 px JPEG 0,7, observação, ícone 📷 com contagem.
- Atualização automática do app no celular.
- Testes: 58 aprovados.

**Scanner (adiantado da Etapa 5)** — ícone de código de barras na busca e ao lado de "+ Adicionar alimento"; câmera traseira (BarcodeDetector), lanterna, campo manual; resolve local → Open Food Facts → revisar/salvar; busca por nome no OFF.

**Etapa 3**
- Peso: vários por dia (vale o último), gráfico com média, histórico com diferença, apagar/desfazer; atualiza o peso do perfil e, se ligado, recalcula a meta.
- Água: copo/500 ml/valor livre, desfazer, meta e tamanho do copo editáveis, navegação por dia.
- Circunferências: lista editável (adicionar/renomear/remover/reordenar), registro por data, diferença vs anterior, gráfico por medida.
- Dobras: Parrillo 9, Pollock 7, Pollock 3, Durnin-Womersley 4, Personalizado (só soma); último protocolo como padrão; %G, MG, MM, densidade; gráfico só do protocolo escolhido; nota do Parrillo; lembrete mensal desligável (no Diário e em Registros).
- Valores incoerentes pedem confirmação. Testes: 75 aprovados (fórmulas conferidas com referências calculadas à mão).

**Etapa 4**
- Progresso (7/30/90 dias/tudo): peso com média móvel de 7 dias (por calendário), calorias médias por semana × meta (barras), aderência ±10%, médias de macros/fibra/sódio × meta, %G por protocolo e circunferências.
- Backup: exportar JSON (fotos opcionais, compartilhar ou baixar), importar com validação de estrutura/versão e confirmação; lembrete no Diário após 30 dias sem backup; apagar tudo com confirmação dupla; uso de armazenamento e versão em Configurações.
- PWA: atalhos no ícone (Adicionar, Ler código, Registrar peso), aviso ao ficar offline, teste garante que sw.js lista todos os arquivos e que a versão bate.
- Leitor de código não abre mais o teclado sozinho.
- Testes: 85 aprovados.

## Pendências / próximas etapas
- Compartilhar para o app: o Android só passa a listar o app em "Compartilhar" quando renovar o WebAPK (até ~1 dia) ou ao reinstalar.
- Etapa 5: entregue (scanner validado pelo Artur).
- Atalhos do ícone: o Android só atualiza ícones/atalhos do app instalado quando renova o WebAPK (pode levar até 1 dia); reinstalar resolve na hora.

## Bugs conhecidos
- Limitação da fonte: na TACO, "Leite, de vaca, integral" (taco-458) e "desnatado, UHT" (taco-457) não têm kcal/macros (NA). O app agora avisa e oferece criar pelo rótulo/Open Food Facts.

## Manutenção
- Ícone novo: usar ic('nome-lucide') e rodar `node scripts/gerar_sprite.mjs` (requer `npm i`). Capturas: `node scripts/capturas.mjs <rótulo>`; contraste: `node scripts/auditar_contraste.mjs`.
- Mudou arquivo publicado → incrementar `VERSAO` em `sw.js` **e** em `js/versao.js`; arquivo JS novo → incluir em `ARQUIVOS` (testes conferem os dois).
- Publicar: `git add -A; git commit; git push` com `$env:GCM_INTERACTIVE='always'`.
- Verificações (requer `npm i`): `node tests/run.js` · `node scripts/fluxos.mjs` · `node scripts/auditar_a11y.mjs` · `node scripts/auditar_contraste.mjs` · `node scripts/medir_desempenho.mjs` · `node scripts/capturas.mjs <rótulo>` + `node scripts/comparar_capturas.mjs <antes> <depois>`.

## v49 (20/12/2026)
- Registros › Dobras e Medidas: botão "Colar histórico" importa avaliações antigas por texto (blocos por data, Picanha = lombar, dobras extras guardadas sem entrar no cálculo, peso mais próximo até 10 dias, desfazer). Dados pessoais ficam só no aparelho/sincronização, nunca no repositório.
- Servidor: aceita o ID OAuth público do app além do do servidor (corrige "Token do Google inválido").

## v50 (20/12/2026)
- Velocidade: o service worker procurava cada arquivo com `caches.match(..., {ignoreSearch})`, que varre TODOS os caches do endereço arturaragao.github.io (o Rádio e o Pato guardam milhares de imagens ali). Agora abre só o cache do Dieta e procura a chave exata, sem a parte `?v=`.
- Configurações › Armazenamento: botão "Ver o que ocupa espaço" separa o total por site (Dieta, Rádio, Pato, outros). O Dieta nunca apaga dados dos outros sites.

## v51 (20/12/2026)
- Metas: proteína e gordura editáveis; o carboidrato fecha as calorias sozinho (Atwater 4/4/9). Dia de treino × descanso com a mesma média semanal, proteína opcional por massa magra (última avaliação de dobras, guardada na meta para o Diário usar igual), atalhos de distribuição e resumo visual.
- Nutrição abre no Chef; abas internas reordenáveis segurando e arrastando.
- Despensa e Compras: "Adicionar vários" por texto, voz ou foto de lista/cupom fiscal (IA pela cota grátis), com prévia editável e sem duplicar.
- Segurar e arrastar (js/arrastar.js) no Diário, Corpo, abas internas e barra de navegação, exceto onde segurar já faz outra coisa.
- Treino › Treinos: cartão "Treino de hoje" (mapa muscular menor, próximo treino, músculos para focar, recomendação local sem IA, alertas). Mapa muscular preto corrigido (filtro SVG em multiply).
- Feito pelo Antigravity (ramos v50-agy-a e v50-agy-b), revisado e juntado pelo Duet.
