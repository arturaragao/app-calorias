# Sincronização v45 — imediata, sem perda (especificação)

Pedido do Artur (20/12/2026): mudar algo no celular ou no PC (mesma conta) tem que aparecer no outro aparelho quase na hora, como no Rádio, e **nenhuma alteração pode se perder**, nem offline. "Sincronizado" só pode aparecer quando o servidor confirmou.

## Princípios
1. Toda gravação local entra primeiro no IndexedDB (já é assim) **e** numa fila de saída persistente (`outbox`). A fila só esvazia com a confirmação do servidor.
2. O servidor guarda **cada registro** separado (store + chave), com hora da alteração, aparelho e um número de sequência crescente. Nada de arquivo inteiro sobrescrevendo outro.
3. Conflito no mesmo registro: vence a alteração mais nova (ts; empate → id do aparelho). **A versão perdedora não é apagada**: vai para a tabela `historico` do servidor (recuperável).
4. Exclusão = marca de exclusão (tombstone) guardada para sempre. Nunca ressuscita.
5. Tempo real: WebSocket com o servidor enquanto o app está aberto; o servidor avisa os outros aparelhos da mesma conta e eles puxam as mudanças. Reserva: puxar ao abrir, ao focar, ao voltar a internet e a cada 30 s.
6. O Google Drive continua como **cópia de segurança diária** (arquivo inteiro, como hoje), não como meio de sincronização. Sem Worker/sessão, o app cai no sync antigo do Drive (não quebrar quem não entrou).

## Servidor (worker/)
- Durable Object `ContaSync` com SQLite (plano grátis: classe em `new_sqlite_classes`), um por conta: `env.CONTA_SYNC.idFromName(email)`.
- `wrangler.toml`: `[[durable_objects.bindings]] name="CONTA_SYNC" class_name="ContaSync"` e `[[migrations]] tag="v1" new_sqlite_classes=["ContaSync"]`. Exportar a classe em `src/index.js`.
- Tabelas:
  - `registros(store TEXT, chave TEXT, valor TEXT, excluido INTEGER, ts INTEGER, aparelho TEXT, seq INTEGER, PRIMARY KEY(store, chave))` + índice em seq.
  - `historico(id INTEGER PRIMARY KEY AUTOINCREMENT, store, chave, valor, excluido, ts, aparelho, substituidoEm INTEGER, motivo TEXT)` — guardar a versão que perdeu (motivo 'conflito') ou a anterior substituída (motivo 'substituido'); manter as 30 últimas por chave e no máximo 120 dias.
  - `meta(k TEXT PRIMARY KEY, v)` com o seq atual.
- Rotas no Worker (todas exigem a sessão existente `exigirSessao`; o e-mail da sessão escolhe o objeto):
  - `POST /sync/enviar` `{aparelho, mudancas:[{op, store, chave, valor|null, excluido, ts}]}` (até 400 mudanças e 6 MB) → aplica em transação, devolve `{ok:[op...], seq}`. Regra: se não existe ou `ts > atual.ts` (empate: aparelho maior) → grava, seq++ e a versão antiga vai ao histórico ('substituido'); senão a recebida vai ao histórico ('conflito') e o `ok` ainda inclui o op (foi guardado). Depois avisa os WebSockets abertos da conta (exceto o do aparelho) `{tipo:'novo', seq}`.
  - `GET /sync/puxar?desde=N&limite=500` → `{mudancas:[...], seq, mais:boolean}` ordenadas por seq.
  - `GET /sync/ws?token=...` → WebSocket (API de hibernação `acceptWebSocket` com tag = aparelho). Validar o token da sessão pelo query param, porque o navegador não manda cabeçalho no WebSocket.
  - `GET /sync/historico?store=&chave=` e `GET /sync/historico/recentes?limite=50` → para a tela de recuperação.
  - `GET /sync/estado` → `{seq, total}`.
- `photos` fica fora do sync em tempo real (só backup do Drive), como hoje.

## Cliente (js/sync.js novo)
- Esquema do IndexedDB v4: stores novas `outbox` (chave = `store|chave`, valor `{store, chave, ts, excluido}`) e `syncMeta` em kv (`seq`, `aparelho` = id aleatório fixo por aparelho em localStorage).
- Gancho em `db.put/del/replaceStore` (o `marcarAlteracoes` de js/db.js): quando a gravação NÃO vem do próprio sync, registrar na outbox (coalescendo por chave, ts = Date.now()). `replaceStore` registra cada chave (e exclusões das que sumiram). Store `photos` e chaves locais de kv ficam fora: lista `KV_LOCAIS` (ex.: meta, tokens/sessão, drive, fileId, syncMeta, preferências só do aparelho como escala de fonte, tour visto). `kv/treinoAtivo` ENTRA (treino aparece no outro aparelho), com envio agrupado.
- Envio: 400 ms depois da última mudança (agrupado), ao voltar online, ao abrir. Lê o valor ATUAL de cada chave no momento do envio. Retentativa com espera crescente (1 s → 60 s). Em `visibilitychange: hidden`/`pagehide`: envio com `fetch(..., {keepalive:true})` se couber (< 60 KB); senão fica na fila (já está salvo no aparelho).
- Recebimento: WebSocket aberto enquanto visível (reconecta com espera crescente; fecha ao esconder); ao receber `novo` → puxar desde seq. Puxar também ao abrir, ao focar, ao ficar online e a cada 30 s visível.
- Aplicar mudança remota: se houver item na outbox para a mesma chave com ts maior → manter o local (ele vai subir). Se o remoto for mais novo → gravar o remoto (com eventos pausados para não voltar à outbox) e, se havia item local pendente, enviar mesmo assim (o servidor guarda como conflito, nada se perde). Depois redesenhar a tela atual (o `aoAtualizar` já existe) sem atrapalhar treino em andamento nem campo com foco.
- Primeira vez numa conta: se o servidor estiver vazio → subir tudo local em lotes. Se já tiver dados → puxar tudo, e subir só as chaves locais que não existem no servidor ou diferem (estas como mudança normal; se perderem, ficam no histórico).
- Migração de quem já usa o Drive: antes da primeira subida, fazer UMA mesclagem com o backup do Drive (mesclarBackup atual) para não perder nada que só estava lá.
- Indicador (o mesmo lugar do atual): bolinha verde "Sincronizado HH:MM" só com outbox vazia e último envio confirmado; amarela "Salvo no aparelho · N pendentes" quando houver fila; cinza "Sem conexão — salvo no aparelho". Tocar mostra detalhes e "Sincronizar agora".
- Configurações › Sincronização: "Alterações recuperáveis" (histórico recente do servidor, restaurar com 1 toque).
- Sair da conta: avisar se houver fila pendente; não apagar a outbox sem confirmação.

## Testes obrigatórios (Node, tests/run.js)
- Servidor (lógica pura extraída do Durable Object, com SQLite simulado em memória): mais novo vence; mais antigo vai ao histórico; tombstone não ressuscita; empate determinístico; puxar desde seq com paginação.
- Cliente com backend em memória + servidor falso: dois aparelhos editando offline e reconectando → os dois convergem e nenhuma versão some (vencedora no registro, perdedora no histórico); exclusão num aparelho e edição no outro; outbox persiste após "recarregar"; mudança remota não volta para a outbox; treino ativo sincroniza.

## Publicação
- `worker/publicar.ps1`: `npx wrangler deploy` dentro de worker/ e depois GET /health; imprimir resultado. Roda no PC pela fila (sem IA).
- Subir versão do app (sw.js, js/versao.js, ?v= do index.html) e registrar em PROGRESSO.md e DECISOES.md.
