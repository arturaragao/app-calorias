# Regras de trabalho originais — App de calorias (literal do CLAUDE.md, 01/12/2026)

# CLAUDE.md — App pessoal de calorias e macros (estilo MyFitnessPal)

Dono: Artur (português do Brasil). Celular: Android, Chrome. Uso só dele: sem login, sem servidor, sem conta.

Objetivo: um app rápido, confiável e bonito para registrar alimentação, metas, peso, água e composição corporal, com **custo zero de tokens/APIs no uso diário**.

\---

## 0\. Regras de trabalho (leia primeiro, sempre valem)

1. **Economize tokens.** Trabalhe por etapas (seção 9). Ao fim de cada etapa: rode os testes, atualize `PROGRESSO.md`, resuma em poucas linhas, diga como testar no celular e **pare** aguardando o OK do Artur.
2. **Retomada entre sessões:** no início de cada sessão leia só `CLAUDE.md`, `PROGRESSO.md` e `DECISOES.md`. Não varra o projeto inteiro. `PROGRESSO.md` = etapa atual, o que está pronto, pendências, bugs conhecidos (curto, atualizado ao fim de cada etapa).
3. **Edite, não reescreva.** Use edições pontuais. Não releia arquivos grandes sem necessidade. **Nunca abra nem imprima `foods.json` inteiro** (use `head`, contagem ou consulta por script).
4. **Dados de alimentos nunca passam pelo chat.** A base é gerada por script a partir de `dados/`.
5. **Atualize os arquivos da pasta do projeto sozinho**, sem pedir confirmação. Pode apagar versões obsoletas.
6. **Só pergunte o que for realmente bloqueante.** As decisões abaixo estão fechadas. Se algo for ambíguo, escolha o padrão sensato, registre uma linha em `DECISOES.md` e siga.
7. **Custo zero no uso diário.** O app NÃO chama IA nem API paga. Só APIs gratuitas e sem chave (Open Food Facts). Exceções autorizadas pelo Artur: estimativa por foto via Gemini (só cota gratuita, chave dele) e backup no Google Drive dele.
8. **Não invente dados nutricionais nem fórmulas.** Valor ausente na fonte = vazio e marcado. Fórmulas científicas: conferir com fonte publicada e citar a referência em comentário no código.
9. Código em seções comentadas, arquivos pequenos, nomes claros. Interface em português do Brasil, vírgula decimal, datas dd/mm/aaaa, semana começando na segunda-feira.
10. Sem dependências externas em tempo de execução, salvo necessidade real (e então de CDN confiável, com fallback offline).

