# App pessoal de calorias e macros (estilo MyFitnessPal)

Dono: Artur (português do Brasil), Android/Chrome, uso só dele: sem login, servidor ou conta. App rápido e bonito para alimentação, metas, peso, água e composição corporal, com **custo zero de tokens/APIs no uso diário**.
Estado: roteiro 2.0 concluído (v28+, base TACO + TBCA, 6.186 itens); pendente só backup no Drive (ID OAuth do Artur). Publicado: https://arturaragao.github.io/app-calorias/ (GitHub Pages, repo PÚBLICO: nada pessoal, só código e dados públicos).

## Estrutura
- HTML + CSS + JS puro (ES modules), sem build, PWA offline (manifest + sw.js com cache versionado). `index.html`, `css/app.css`, `js/*.js` (db, foods, diary, goals, body, progress, scanner, settings, ui, utils…), `foods.json`, `porcoes.json`.
- `dados/` planilhas/JSONL de origem (TACO, TBCA) · `scripts/` (importar_alimentos.py idempotente, auditorias a11y/contraste, fluxos, capturas, servidor.mjs) · `tests/` · docs: `PROGRESSO.md` (estado/versões), `DECISOES.md`, `DESIGN.md`, `README.md`.

## Comandos
- Testes: `node tests/run.js` (ou `npm test`; sem framework). Só resumo ao Artur (aprovados/reprovados).
- Base de alimentos: `python scripts/importar_alimentos.py` (gera foods.json a partir de `dados/`). Servidor local: `node scripts/servidor.mjs`; conferir que abre sem erro de console antes de concluir.
- Publicar: commit + push na main (Pages). Subir a versão do cache do sw.js a cada entrega.

## Regras do Artur
- Economize tokens; por etapa: testes, atualizar `PROGRESSO.md`, resumir em poucas linhas, dizer como testar no celular.
- Retomada: ler só este arquivo, `PROGRESSO.md` e `DECISOES.md`; não varrer o projeto. Edição pontual; NUNCA abrir/imprimir `foods.json` inteiro (head, contagem ou script). Dados de alimentos nunca passam pelo chat.
- Atualizar arquivos da pasta sem pedir confirmação; só perguntar o realmente bloqueante (padrão sensato + 1 linha em `DECISOES.md`).
- Custo zero no uso: sem IA/API paga; só APIs gratuitas sem chave (Open Food Facts). Exceções autorizadas: foto por Gemini (cota grátis, chave dele) e backup no Drive (detalhe em docs/REGRAS-ORIGINAIS.md).
- Não inventar dados nutricionais nem fórmulas (ausente = vazio; fórmula com fonte citada no código).
- Código em seções comentadas, arquivos pequenos; UI pt-BR, vírgula decimal, dd/mm/aaaa, semana começa na segunda; sem dependências em runtime (salvo CDN com fallback).
- Caminhos relativos sempre (roda em subpasta do Pages). Mobile-first, toque ≥ 44 px. Tema escuro verde+preto, claro verde+branco pastéis, sem neon.
- Datas locais (AAAA-MM-DD, nunca UTC); item do diário guarda snapshot dos nutrientes; `schemaVersion` com migração; calcular com precisão total e arredondar só na exibição.

## Armadilhas ativas
- Esquema/IndexedDB: mudar estrutura sem migração quebra dados do Artur → sempre migrar e testar.
- Esquecer de subir a versão do cache do sw.js → celular não atualiza.
- Fórmulas (Mifflin, Parrillo 9, Pollock 7/3, Durnin-Womersley, Siri): referências em `DECISOES.md`; teste de referência: homem 30a, 80 kg, 180 cm → TMB 1780, TDEE×1,55 = 2759.

## Abrir sob demanda
- `docs/ESPECIFICACAO.md` — arquitetura, modelo de dados, base de alimentos, funcionalidades 4.1–4.7, cálculo, validação, testes, hospedagem, etapas, futuro (abrir ao mexer numa área; numeração = "CLAUDE.md seção X" dos comentários).
- `docs/REGRAS-ORIGINAIS.md` — texto original das regras de trabalho e exceções de custo zero.
- `PROGRESSO.md` (histórico por versão), `DECISOES.md`, `DESIGN.md` — abrir ao mexer em UI/decisões passadas.
