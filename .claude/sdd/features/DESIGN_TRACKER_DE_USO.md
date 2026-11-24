# DESIGN: Tracker de uso

> Desenho técnico da frente 6: uma thread lê, de forma incremental, as transcrições do Claude Code e os arquivos de sessão do Codex ligados a cada task; o serviço de uso soma por sessão, worker, task e modelo; a cota do Claude chega pela statusline que o app passa só às próprias sessões, e a do Codex sai do `rate_limits` que o Codex grava no arquivo de sessão. Sem credencial, sem rede.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | TRACKER_DE_USO |
| **Data** | 24/11/2026 |
| **Autor** | Claude (worker da task `proxima-etapa-do-app-seis-frentes`) |
| **DEFINE** | [DEFINE_TRACKER_DE_USO.md](./DEFINE_TRACKER_DE_USO.md) (v1.1, Q1 a Q3 decididas pelo Marcus em 24/11/2026, D-018) |
| **Etapa anterior** | [DESIGN_SUBAGENTES_NO_FLUXO.md](./DESIGN_SUBAGENTES_NO_FLUXO.md). As Decisões 13 a 49 continuam valendo; as deste documento começam na 50 |
| **Repositório / Camada** | `orquestrador` / `app/` (script de statusline, canal, serviço de uso novo com thread de leitura, motor, protocolo, faixa do topo, painel da task, Fluxo). Skill `orq` e `orq.mjs` não mudam |
| **Status** | Pronto para o build: Q1 a Q3 decididas pelo Marcus pela recomendação, que já era a desenhada |
| **Quem faz o build** | `/workflow:build` no modelo `claude-opus-5-5`, em `feat/orquestrador-app`, com typecheck e o passo a passo no app |

---

## Passo 0: as provas

Fontes: documentação atual pelo Context7, consultada em 24/11/2026 (`/websites/code_claude` para o Claude Code, `/openai/codex` para o Codex CLI, `/websites/electron-vite_guide`); o mapa do Orca 1.4.271 (`mapa-uso-orca.md`, somente leitura, de 24/11/2026); e arquivos reais desta máquina, lidos sem rede (Claude Code 2.1.331, `codex-cli 0.147.0`).

### Claude Code

| # | Fato | Fonte | Documentado? |
|---|---|---|---|
| F1 | O JSON da statusline traz `rate_limits` a partir do 2.1.80: "Added `rate_limits` field to statusline scripts for displaying Claude.ai rate limit usage (5-hour and 7-day windows with `used_percentage` and `resets_at`)" | code.claude.com/docs/en/changelog, 2.1.80 | Sim |
| F2 | `rate_limits.five_hour` e `rate_limits.seven_day`, cada um com `used_percentage` (0 a 100) e `resets_at` ("the Unix epoch seconds when the window resets"). Atrás de um gateway, `spend_limit` | code.claude.com/docs/en/statusline, "Rate limit usage" | Sim |
| F3 | Quando vem: "appears only for claude.ai Pro, Max, and Ultra subscribers … Even then, it appears only after the first API response in the session. Each window … may be independently absent, and Claude Code drops a window once its `resets_at` time passes" | code.claude.com/docs/en/statusline, "Fields that may be absent" | Sim |
| F4 | A statusline roda no início da sessão (e ao retomar), a cada mensagem nova do assistente, ao fim do `/compact`, na troca de modo de permissão, quando uma janela de `rate_limits` chega ao `resets_at`, e no `refreshInterval` se houver | code.claude.com/docs/en/statusline, "When the status line updates" | Sim |
| F5 | `--settings <arquivo ou JSON>` vale "for that session only"; a chave passada ali vence a mesma chave do `~/.claude/settings.json`; só os gerenciados ficam acima | code.claude.com/docs/en/settings, "Settings precedence"; code.claude.com/docs/en/cli-reference | Sim |
| F6 | A statusline também traz `cost.total_cost_usd` (estimativa local a preço de lista), `model`, `session_id`, `context_window` | code.claude.com/docs/en/statusline; code.claude.com/docs/en/costs ("computed locally from token counts at list price") | Sim |
| F7 | O `usage` de cada mensagem tem `input_tokens`, `output_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`; com várias ferramentas no mesmo turno, as mensagens repetem o mesmo id: "deduplicate by ID to avoid double-counting" | code.claude.com/docs/en/agent-sdk/cost-tracking | Sim (no Agent SDK) |
| F8 | No Agent SDK, o `output_tokens` de cada mensagem é o do início da resposta ("a placeholder"); o real vem na mensagem `result` | code.claude.com/docs/en/agent-sdk/cost-tracking, "Read output tokens from the result message" | Sim (no SDK). Na transcrição, ver F11 |
| F9 | `/usage` (aliases `/cost`, `/stats`) mostra o custo da sessão e as barras de cota do plano; para assinantes, "the session cost figure isn't relevant for billing purposes" | code.claude.com/docs/en/commands; code.claude.com/docs/en/costs | Sim |
| F10 | OpenTelemetry: `CLAUDE_CODE_ENABLE_TELEMETRY=1` e exportador OTLP exportam métricas de uso | code.claude.com/docs/en/monitoring-usage | Sim (alternativa rejeitada, Decisão 50) |
| F11 | Na transcrição `.jsonl`, as linhas `type: "assistant"` têm `message.id`, `requestId`, `message.model`, `message.usage` com `input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`, `cache_creation` (5 min e 1 h) e outros. Em 2 transcrições reais: 404 linhas, 230 chaves `message.id:requestId`; as linhas repetidas da mesma chave têm `usage` idêntico, com saída plausível (3.267 e 5.286 com `stop_reason: tool_use`); 2 linhas sem `requestId` | `~/.claude/projects/C--Users-<usuario>-Documents-Projetos-orquestrador/9245b3b9-….jsonl` e `6d6ad5e0-….jsonl`, script de leitura no scratchpad | **Não** (formato interno) |
| F12 | Subagentes: `<pasta>/<sessão>/subagents/agent-<id>.jsonl` (e `subagents/workflows/wf_<id>/`), linhas com `isSidechain: true` e o `sessionId` da sessão-mãe | Mapa 2.1; DESIGN_SUBAGENTES_NO_FLUXO F7 e F8 | **Não** |
| F13 | A statusline global desta máquina é do Orca (`~/.claude/settings.json → statusLine → ~/.orca/agent-hooks/claude-statusline.cmd`), que sai sem fazer nada sem `ORCA_PANE_KEY`. O app tira `ORCA_*` do ambiente dos seus terminais (`FORA_DO_AMBIENTE`, `app/src/main/terminais/gerente.ts:42`) | Mapa 1.1, fonte B; código do app | - |
| F14 | O app já abre o `claude` com `--settings <dados>/ganchos.json` (`sessoesDoApp.ts:316`, `index.ts:143-144`) e já tem o canal local com ficha por terminal (`canal/servidor.ts`), que hoje recusa tipos que não são `gancho` nem `worker` (`servidor.ts:58`) | Código do app | - |

### Codex CLI

| # | Fato | Fonte | Documentado? |
|---|---|---|---|
| F15 | O evento `token_count` é `TokenCountEvent { info: Option<TokenUsageInfo>, rate_limits: Option<RateLimitSnapshot> }`; "Optional means unknown — UIs should not display when `None`" | `codex-rs/protocol/src/protocol.rs` (Context7 `/openai/codex`) | Sim (protocolo, código público) |
| F16 | `TokenUsageInfo` tem `total_token_usage` e `last_token_usage`, cada um com `input_tokens`, `cached_input_tokens`, `cache_write_input_tokens`, `output_tokens`, `reasoning_output_tokens`, `total_tokens`; depois da compactação, `fill_to_context_window` refaz o total (o acumulado pode cair) | Mesma fonte | Sim |
| F17 | `RateLimitSnapshot` tem `limit_id`, `primary` e `secondary` (`RateLimitWindow`: `used_percent`, `window_minutes`/`window_duration_mins`, `resets_at`), `credits`, `plan_type`; o `account/rateLimits/read` do `app-server` devolve o mesmo formato | `codex-rs/app-server-protocol/src/protocol/v2/account.rs` | Sim (protocolo) |
| F18 | No arquivo de sessão (`~/.codex/sessions/AAAA/MM/DD/rollout-*.jsonl`), cada `event_msg` com `payload.type: "token_count"` traz `rate_limits` gravado em snake_case: `{"limit_id":"codex","primary":{"used_percent":3,"window_minutes":300,"resets_at":1795144996},"secondary":{"used_percent":44,"window_minutes":10080,…},"plan_type":"team",…}`; a primeira linha é `session_meta` com `id`, `timestamp`, `cwd`, `originator`, `cli_version`; o `turn_context` traz `model` e `effort` | `rollout-2026-11-19T18-33-13-01a1f5f1-….jsonl` (16 de 16 eventos `token_count` com `rate_limits`, `codex exec` 0.147.0) | Formato do arquivo: **não** |
| F19 | Volume: `~/.claude/projects` tem 870 `.jsonl` (5,7 GB; 575 arquivos e 3,5 GB nos últimos 30 dias) em 58 pastas; `~/.codex/sessions` tem 460 arquivos (154 MB) | `Get-ChildItem` nesta máquina | - |

### Electron e o que o Orca usa sem documentação

| # | Fato | Fonte | Documentado? |
|---|---|---|---|
| F20 | O `electron-vite` cria um worker do Node importando `./arquivo?modulePath` e passando o caminho a `new Worker(...)` (forma recomendada); o build é isolado | electron-vite.org/guide/dev, "Multi-threading" (Context7 `/websites/electron-vite_guide`); o app usa `electron-vite ^6.0.0` | Sim |
| F21 | O Orca lê a cota do Claude em `GET https://api.anthropic.com/api/oauth/usage` (cabeçalho `anthropic-beta: oauth-2025-04-20`, token de `.credentials.json`) e a do Codex em `https://chatgpt.com/backend-api/wham/usage` (token de `auth.json`) e por `codex app-server` → `account/rateLimits/read` | Mapa 1.1 e 1.2 (código do Orca 1.4.271) | **Não documentados** (os dois endpoints). Risco: mudam sem aviso, exigem a credencial do Marcus, o Orca já trata 429 como caso comum |
| F22 | `orca account list --json` traz a cota por conta, mas pede ao Orca para renovar janelas vencidas (`refreshStaleUsage`), o que pode chamar a rede | Mapa 1.3 e 5 (`out/cli/accounts/account.js:161-165`) | Formato interno do Orca |

**O que não foi provado**, por não poder abrir sessão de agente nem chamar o Codex: se o comando da statusline herda `ORQ_APP_*` e `CLAUDE_CONFIG_DIR` (A-U4); se o Codex interativo grava `session_meta` e o primeiro `user_message` como o `codex exec` (A-U8); o formato real de `/usage` para a comparação do SC2. O build começa por isso (ver "Primeiro passo do build").

---

## Visão geral

```text
 claude (terminal do app) ── --settings ganchos.json { hooks: …, statusLine: statusline.cjs }
   │  stdin da statusline (a cada resposta)              stdin dos ganchos (Stop, SubagentStop…)
   ▼                                                        ▼
 app/scripts/statusline.cjs ── não imprime nada ──┐   app/scripts/gancho.cjs
   { tipo: 'statusline', conta, rate_limits, … }  │         │
   ▼                                              ▼         ▼
 canal/servidor.ts ── aoStatusline ── sessoesDoApp.ts ── aoGancho (Stop → uso.marcar)
   │
   ▼
 main/uso/servico.ts (processo de fundo)
   ├─ cotas: Map<conta, CotaDaConta>  ← statusline (Claude)  ← codex.ts: último token_count (Codex)
   ├─ ligacoes.ts: projetos, tasks, eventos, conversas, catálogo → Ligacao[] (sessão → worker → task)
   ├─ a cada 5 s (janela visível) / 30 s (fundo), ou já com o Stop:
   │     arquivos ligados com tamanho novo ──► thread varredura.ts (?modulePath)
   │                                              lê do deslocamento salvo até o último '\n',
   │                                              devolve respostas { chave, ts, modelo, tokens }
   ├─ aplica duplicata (Decisão 53), soma por arquivo → sessão → worker/papel → task (Decisão 54)
   └─ grava uso.json (atômico, no máximo a cada 10 s e ao sair)
   ▼  retrato (estado.ts: estado.uso)
 renderer: FaixaDeStatus (chips de cota) · PainelDaTask (bloco Consumo) · fluxo.ts (dica do worker)
```

---

## Componentes

| Componente | Função | Onde |
|---|---|---|
| Regras puras | Tipos; linha → resposta; chave de duplicata; somas; diferença do Codex; janela de cota e "sem dado"; task em foco | `app/src/shared/uso.ts` (novo) |
| Preços (Q1) | Tabela por modelo e fórmula do custo | `app/src/shared/precos.ts` (novo) |
| Leitor incremental | Lê de um deslocamento até o último fim de linha; detecta arquivo trocado | `app/src/main/uso/leitor.ts` (novo) |
| Thread de leitura | Lê e interpreta as linhas fora da linha principal | `app/src/main/uso/varredura.ts` (novo, entrada do worker) |
| Arquivos do Claude e do Codex | Acha a transcrição, os subagentes e os arquivos de sessão do Codex; lê o começo para citar task e conversa | `app/src/main/uso/arquivos.ts` (novo) |
| Ligações | Sessão → worker → task, do app e do Orca, gravadas | `app/src/main/uso/ligacoes.ts` (novo) |
| Serviço | Estado, ritmo, cotas, somas, `uso.json`, retrato | `app/src/main/uso/servico.ts` (novo) |
| Statusline | Repassa o JSON ao canal, sem imprimir | `app/scripts/statusline.cjs` (novo) |
| `--settings` | Ganha `statusLine` | `app/src/main/terminais/ganchos.ts` |
| Canal | Tipo `statusline` | `app/src/main/canal/servidor.ts` |
| Sessões do app | Repassa a statusline com a conta e o terminal; avisa o serviço no `Stop` e no `SubagentStop` | `app/src/main/terminais/sessoesDoApp.ts` |
| Motor e protocolo | `estado.uso` no retrato; o tick chama o serviço | `app/src/main/estado.ts`, `app/src/shared/protocolo.ts`, `app/src/main/index.ts` |
| Tela (Q2) | Chips de cota, bloco Consumo, dica do node | `App.tsx`, `PainelDaTask.tsx`, `app/src/shared/fluxo.ts`, `estilo.css` |
| Aceite | Contagem independente e conferências | `app/scripts/aceite.mjs` (modo `uso`) |

---

## Requisito → arquivo e função

| Req. | Arquivo | Função ou tipo |
|---|---|---|
| M1, M6 | `shared/uso.ts` | `respostaDoClaude(linha: unknown): RespostaLida \| null`: só `type === 'assistant'`, `message.model !== '<synthetic>'`; tokens de `message.usage` (`cacheGravado1h = min(cache_creation.ephemeral_1h_input_tokens, cache_creation_input_tokens)`, `cacheGravado5m = resto`) |
| M2 | `main/uso/arquivos.ts` | `arquivosDaSessao(transcricao, claudeSessionId)`: o `.jsonl` + `agent-*.jsonl` de `<sessão>/subagents/` até dois níveis abaixo (pega `workflows/wf_*`); marca `subagente: true` |
| M3 | `shared/uso.ts` | `chaveDaResposta(linha)`: `msg:<message.id>:<requestId>`, senão `msg:<message.id>`, senão `uuid:<uuid>`; `hashCurto(chave)` (FNV-1a 64 bits, 16 hex) |
| M3 | `main/uso/servico.ts` | `aplicarRespostas(arquivo, respostas)`: Decisão 53 |
| M3 (linha incompleta) | `main/uso/leitor.ts` | `lerNovasLinhas(caminho, estado)`: para no último `\n`; o resto fica para a próxima leitura |
| M4 | `main/uso/ligacoes.ts` | `ligacoesDoApp(catalogo)`: `claudeSessionId` + `sessoesAnteriores` de cada registro, com `papel`, `task`, `conversa` |
| M4, M9 | `main/uso/ligacoes.ts`, `arquivos.ts` | `ligarCodex(registro, rollouts)`: Decisão 56 |
| M5 | `shared/uso.ts` | `taskEmFoco(eventosDoOrquestrador, ts)`: Decisão 54 |
| M5, M6 | `main/uso/servico.ts` | `consumoDasTasks()`: `ConsumoDaTask { total, porModelo, porPapel, workers, semTask, parcial }` |
| M7 | `main/uso/ligacoes.ts` | `ligacoesDoOrca(leituras, citacoes)`: Decisão 51, pistas 4 e 5 |
| M7 | `main/uso/arquivos.ts` | `citacoes(caminho)`: lê até 64 KiB do começo; o primeiro `type: "user"` com texto; extrai `orq/tasks/<task>/`, `[orq:<task>]` e `C-[0-9a-f]{6}` |
| M8 | `scripts/statusline.cjs`, `canal/servidor.ts`, `sessoesDoApp.ts`, `servico.ts` | `aoStatusline(terminal, dados)` → `servico.lerStatusline(conta, dados, agora)` |
| M9 | `main/uso/varredura.ts`, `shared/uso.ts` | `respostaDoCodex` (diferença positiva, Decisão 56), `cotaDoCodex(rate_limits)` por `window_minutes` |
| M10 | `shared/uso.ts` | `janelaNaTela(leitura, agora): JanelaDeCota` (Decisão 57) |
| M11 | `shared/uso.ts`, `servico.ts` | `contaDoClaude(configDir)`, `contaDoCodex(codexHome)`; `cotas: Map<string, CotaDaConta>` (Decisão 58) |
| M12 | `terminais/ganchos.ts` | `montarSettings(node, gancho, statusline)`: só o arquivo do app; nenhuma escrita fora de `userData` |
| M13 | `scripts/statusline.cjs` | Nunca escreve na saída padrão |
| M14 | todos os módulos novos | Sem `fetch`, `http(s)`, `net.connect` para fora do canal, sem ler credencial (AT-U20 confere por busca) |
| M15 | `main/uso/servico.ts` | `carregar()`/`gravar()` de `<userData>/uso.json`; nada depende do Orca |
| M16 | `main/uso/varredura.ts` | Thread `worker_threads` por `?modulePath` (F20) |
| S1 (Q1 b) | `shared/precos.ts` | `custoDe(modelo, tokens): number \| null` |
| S2 | `PainelDaTask.tsx` | Modelo pedido (`WorkerDaTask.modelo`) ao lado de `porModelo`; marca quando há modelo usado diferente |
| S3 | `servico.ts`, `sessoesDoApp.ts` | `marcar(claudeSessionId)` no `Stop`/`SubagentStop`: próxima varredura em até 1 s |

---

## Decisões

### Decisão 50: O consumo sai das transcrições e dos arquivos de sessão, lidos pelo próprio app

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** o Marcus pediu consumo por sessão, worker e task, partindo do Orca. O Orca soma tokens das transcrições (mapa 2.1), mas por sessão, worktree, modelo e dia, e só quando a varredura está ligada (a do Claude nunca foi, aqui).

**Escolha:** o app lê as mesmas fontes com a mesma regra de linha do Orca: `message.usage` das linhas `assistant` do Claude (F11, F12) e o `token_count` do Codex (F15, F16, F18). A soma é do app, porque só ele sabe a ligação com task e worker.

**Por quê:** é a única fonte que cobre sessões do app e do Orca, abertas e encerradas, com subagentes, e que existe depois de o app reabrir.

**Alternativas rejeitadas:**
1. Caches do Orca (`orca-claude-usage.json`, `orca-codex-usage.json`): formato interno (`schemaVersion` 7), sem task, e o do Claude não existe nesta máquina.
2. `cost.total_cost_usd` da statusline (F6): só nas sessões do app, sem quebra por tipo de token nem por subagente, e zera no `/clear`. Fica como conferência no aceite (SC1).
3. OpenTelemetry (F10): documentado, mas exige um receptor OTLP no app (servidor novo), variáveis em cada sessão, e não cobre sessões do Orca nem o passado.
4. Ganchos: nenhum evento traz `usage`.

**Consequências:** o app depende de dois formatos internos (F11, F18). O parser ignora linha que não entende, e os testes usam amostras reais anotadas com a versão.

---

### Decisão 51: A ligação sessão → worker → task é do tracker, e fica gravada

**Contexto:** o catálogo guarda no máximo 200 sessões (`catalogo.ts:47`) e o motor lê no máximo 200 eventos por task (`projetos.ts:28`). Sessões do Orca não estão no catálogo. Uma ligação perdida apagaria o consumo de uma task antiga.

**Escolha:** `ligacoes.ts` monta, a cada mudança do registro ou do catálogo, a lista `Ligacao { sessao, projetoId, task | null, conversa | null, papel: 'orquestrador' | 'worker' | 'conversa', worker: chave | null, origem: 'app' | 'orca', agente, arquivo | null }`, por cinco pistas, da mais forte para a mais fraca:

1. **Orquestrador do app:** a conversa com `claudeSessionId`, mais os registros do catálogo daquela conversa com papel `orquestrador` (o id atual e os `sessoesAnteriores`).
2. **Worker do app:** cada `worker-iniciado`/`worker-movido` com `workerApp` → registro do catálogo → sessões. A chave do worker é a mesma de `WorkerDaTask.chave` (`projetos.ts`), para o painel juntar.
3. **Worker Codex do app:** Decisão 56.
4. **Orquestrador do Orca:** a conversa com `sessionId` quando existe `<sessionId>.jsonl` numa pasta de transcrição; senão, a transcrição cujo primeiro pedido cita o id da conversa (`C-xxxxxx`).
5. **Worker do Orca:** `worker-iniciado` sem `workerApp` → a transcrição cujo primeiro pedido cita `orq/tasks/<task>/` ou `[orq:<task>]`, criada entre a abertura da task e o fim dela mais um dia.

Os eventos da task são lidos pelo próprio tracker (`lerEventos(pasta, 100_000)`), só quando o `eventos.jsonl` muda de tamanho. Toda ligação achada fica gravada em `uso.json`; uma ligação só sai quando a task sai do registro. As citações das pistas 4 e 5 são lidas uma vez por arquivo (o primeiro pedido não muda) e ficam gravadas.

**Alternativas rejeitadas:**
1. Usar só o catálogo e os 200 eventos do retrato: perde tasks antigas.
2. `identificar.ts` (frente 2) para sessões do Orca: precisa do Orca aberto e lê a conversa pelo CLI; a pista do texto funciona com o Orca fechado (M15).

**Consequências:** a pista 5 depende do texto do pedido do worker. Worker do Orca que não cite a pasta da task fica de fora e a task mostra "parcial" (há worker sem transcrição achada).

---

### Decisão 52: Leitura incremental numa thread, com o estado de cada arquivo em `uso.json`

**Contexto:** 5,7 GB de transcrições (F19); uma transcrição de orquestrador passa de 4 MB e cresce a cada resposta. O processo de fundo também atende ganchos, canal e terminais; um `JSON.parse` de milhares de linhas na linha principal atrasaria tudo isso (M16).

**Escolha:**
- Só os arquivos ligados (Decisão 51) são lidos.
- Por arquivo, o serviço guarda `{ deslocamento, tamanho, mtimeMs, sessao, subagente, porModelo, chaves, recentes, respostas? }`. A cada passo, um `stat` por arquivo; só os que cresceram vão à thread, com o deslocamento.
- A thread (`varredura.ts`, criada por `import caminho from './varredura?modulePath'` e `new Worker(caminho)`, F20) lê do deslocamento até o último `\n`, faz o `JSON.parse` e devolve só as respostas compactas `{ hash, ts, modelo, tokens }` e o novo deslocamento. Não guarda estado: o serviço é o dono.
- Arquivo menor que o deslocamento salvo (trocado ou cortado): o serviço apaga a contribuição daquele arquivo (porModelo, chaves, respostas) e lê de novo do zero.
- `uso.json` é gravado por arquivo temporário + `rename` (como o catálogo, `catalogo.ts:69-72`), no máximo a cada 10 s quando mudou e ao sair. Corrompido: vira `uso.json.bak` e tudo é relido (mais lento, mesmo resultado).
- A thread é única, criada sob demanda e encerrada depois de 60 s parada (como o Orca, mapa 2.2).

**Alternativas rejeitadas:**
1. Ler na linha principal com `readline` assíncrono: o parse continua na linha principal.
2. `utilityProcess` do Electron: processo inteiro para um trabalho que a thread resolve; mais caro para abrir.
3. Reler o arquivo todo a cada mudança, como o `transcricao.ts` faz com os últimos 3 MB: o consumo precisa do arquivo inteiro.

**Consequências:** a primeira leitura de muitas tasks antigas pode levar dezenas de segundos, em segundo plano; a tela mostra "lendo…" no bloco Consumo até terminar.

---

### Decisão 53: Duplicata pela chave da resposta, com o maior valor, dentro e entre arquivos

**Contexto:** o Claude Code grava uma linha por bloco da mesma resposta, repetindo o `usage` (F7, F11: 404 linhas para 230 respostas). Sessão retomada ou bifurcada pode copiar respostas para outro arquivo. E, pelo F8, um `output_tokens` provisório não pode ser descartado de saída.

**Escolha:** a chave é a de `chaveDaResposta` (M3). Para cada resposta que a thread devolve:
- se o hash está entre as 64 respostas mais recentes **do mesmo arquivo** (`recentes`, com os tokens já contados): soma só a diferença positiva de cada campo (fica o maior valor);
- se o hash já foi contado **por outro arquivo** (conjunto global, montado das `chaves` de todos os arquivos): ignora;
- senão: conta, e guarda o hash em `chaves` e em `recentes`.

**Por quê:** as linhas repetidas de uma resposta vêm juntas no mesmo arquivo (F11), então 64 bastam para o "maior valor"; o conjunto global evita contar duas vezes a cópia em outro arquivo. Guardar o hash (16 caracteres) e não a chave inteira mantém o `uso.json` pequeno (cerca de 2 MB para 100 mil respostas).

**Alternativas rejeitadas:**
1. Duplicata só dentro do arquivo: conta duas vezes a sessão bifurcada (AT-U02).
2. "Primeira linha vale": erra se a primeira tiver o `output_tokens` provisório.

**Consequências:** uma resposta copiada conta na sessão do arquivo lido primeiro. O total da task não muda; a divisão entre sessões pode mudar. Aceito.

---

### Decisão 54: O orquestrador de várias tasks divide o consumo pela task em foco

**Contexto:** uma conversa do orquestrador pode cuidar de mais de uma task (Decisão 11), e a frente 5 (fila de tasks por sessão) torna isso comum. Somar o orquestrador inteiro em cada task contaria duas vezes.

**Escolha:** para arquivos de orquestrador, o serviço guarda as respostas compactas (`[ts, modelo, tokens]`, em `respostas`). No cálculo, cada resposta vai para a task do último evento com `ator: 'orquestrador'` gravado nas tasks daquela conversa com `em` ≤ `ts` da resposta (`taskEmFoco`); sem evento antes, vai para "conversa, sem task". Com uma task só na conversa, tudo vai para ela, desde a primeira resposta.

**Alternativas rejeitadas:**
1. Orquestrador fora do total da task: o Marcus pediu consumo por task, e o orquestrador costuma ser a maior parte.
2. Dividir em partes iguais: não reflete o trabalho.

**Consequências:** o orquestrador que pensa sobre a task B antes de gravar o primeiro evento dela conta esse trecho na task anterior. O painel mostra a linha "conversa, sem task" quando ela não é zero, e AT-U07 confere que nada some e nada dobra.

---

### Decisão 55: Cota do Claude pela statusline das sessões do app, num `--settings` próprio

**Contexto:** a única fonte documentada da cota é o `rate_limits` da statusline (F1 a F3). A global é do Orca (F13) e não pode ser trocada (M12). O app já abre o `claude` com `--settings` (F14), que vale só para aquela sessão e vence o arquivo do usuário (F5).

**Escolha:**
- `montarSettings` ganha `statusLine: { type: 'command', command: '"<node>" "<app>/scripts/statusline.cjs"', padding: 0 }`, sem `refreshInterval` (os eventos do F4 bastam).
- `statusline.cjs` lê o JSON, monta `{ tipo: 'statusline', terminal, ficha, conta: process.env.CLAUDE_CONFIG_DIR ?? '', dados: { session_id, version, model: model?.id, rate_limits } }` (só esses campos; o resto do JSON não sai do script), manda pelo canal como o `gancho.cjs`, **não imprime nada** e sai em até 300 ms, com ou sem resposta.
- `servidor.ts` aceita o tipo `statusline` com a mesma ficha; `sessoesDoApp.ts` repassa a `deps.aoStatusline(terminal, registro.claudeSessionId, conta, dados)`.
- `servico.lerStatusline`: sem o objeto `rate_limits` (início de sessão, conta de API), não muda nada; com ele, cada janela presente vira leitura `{ usadoPct, zeraEm: resets_at × 1000, lidaEm: agora, fonte: 'statusline', terminal }`; janela ausente vira "sem dado (a sessão não informou)" naquela conta.

**Por quê:** documentado, sem credencial, sem rede (é o próprio Claude Code que já tem o dado da última resposta), e a tela do terminal fica como hoje: a statusline do Orca já sai sem imprimir nos terminais do app, porque o app tira `ORCA_*` (F13).

**Alternativas rejeitadas:**
1. **Sobrescrever ou editar a statusline global:** quebra o Orca (M12).
2. **Encadear o script do Orca:** nos terminais do app ele não faz nada (sem `ORCA_PANE_KEY`); seria um processo a mais por resposta, à toa.
3. **`orca account list --json`** (F22): não toca em credencial e traz contas inativas, mas pede ao Orca para renovar janelas vencidas pela rede e só funciona com o Orca aberto.
4. **Endpoint OAuth interno** (F21): não documentado, exige ler o token do Marcus, e o Orca já sofre 429 nele.

Decidido pelo Marcus em 24/11/2026 (D-018): Q3 (a), só fontes locais, mostrando a idade da leitura. Sem `orca account list` e sem endpoints internos; `servico.ts` tem só as fontes `statusline` e `codex`.

**Consequências:** sem sessão do app respondendo, a cota do Claude envelhece; a faixa mostra "lida há 2 h", e a janela que passou do reset vira "sem dado" (Decisão 57). Um `statusLine` de projeto ou local (`.claude/settings*.json`) ficaria abaixo do `--settings` e não muda nada.

---

### Decisão 56: Cota e consumo do Codex pelos arquivos de sessão

**Contexto:** o Orca lê a cota do Codex pelo `codex app-server` e por um endpoint web (F21). O próprio Codex grava o `rate_limits` em cada `token_count` (F15, F18).

**Escolha:**
- **Cota:** a cada passo, o serviço olha os arquivos de `~/.codex/sessions` das pastas de hoje e de ontem (e o mais recente de todos na primeira vez), lê só o trecho novo, e guarda o `token_count` com `rate_limits` de maior `timestamp`. A janela é escolhida por `window_minutes` (300 → 5 h, 10080 → semana), não pela posição `primary`/`secondary`; com vários `limit_id`, vale `codex`. `plan_type` vira `plano`.
- **Consumo de um worker Codex do app:** o arquivo cujo `session_meta.cwd` é a pasta do worker (comparação sem diferença de maiúsculas e barras), com `session_meta.timestamp` entre 10 s antes e 2 min depois do `criadaEm` do registro, e cujo primeiro `user_message` começa com `Você é um worker da task <task> (<papel>)` (o pedido inicial de `workers.ts:211`). Mais de um candidato: vale o mais próximo no tempo; nenhum: "sem transcrição".
- **Soma:** por evento, a diferença de cada campo entre o `total_token_usage` atual e o anterior; diferença negativa (compactação, F16) não conta e o atual vira a nova base. O modelo vem do `turn_context` mais recente antes do evento. `entrada` exclui `cached_input_tokens` (no Codex, o cache está dentro do `input_tokens`).

**Alternativas rejeitadas:**
1. `codex app-server` + `account/rateLimits/read`: abre um processo do Codex, que chama a rede com a credencial; documentado como protocolo, mas é chamada de rede nova.
2. `wham/usage`: não documentado e exige `auth.json` (F21).
3. Somar `last_token_usage`: o mesmo `info` pode vir repetido em eventos seguidos (o evento é reenviado com o estado guardado, F15), e contaria duas vezes.

**Consequências:** a cota do Codex é a do último Codex que rodou nesta máquina, qualquer conta (os perfis do Orca apontam para a mesma pasta `sessions`, mapa 3). A conta gravada é `codex:~/.codex` até a frente 7 abrir o Codex com `CODEX_HOME` próprio.

---

### Decisão 57: "Sem dado" é um estado, não um número

**Contexto:** M10. Mostrar 0% quando não há leitura faria o Marcus achar que tem cota sobrando.

**Escolha:** `JanelaDeCota = { tipo: 'valor', usadoPct, zeraEm, lidaEm, fonte } | { tipo: 'semDado', motivo, desde? }`, calculada na hora da tela por `janelaNaTela(leitura, agora)`:

| Situação | Mostra |
|---|---|
| Nenhuma leitura para a conta | "sem dado (nenhuma sessão do app respondeu ainda)" |
| A sessão mandou `rate_limits` sem a janela | "sem dado (a sessão não informou)" |
| `zeraEm` ≤ agora | "zerou às HH:MM, sem leitura nova" |
| Leitura válida | "12% · zera qua. 02:59 · lida há 3 min" |

No consumo: arquivo ligado que não existe vira "sem transcrição", e a soma em que ele entra fica `parcial: true` ("parcial" na tela). Modelo fora da tabela de preços (Q1) também marca `parcial` no custo.

**Alternativas rejeitadas:** `null` como 0 na tela; esconder o chip (o Marcus não saberia se o app está lendo).

---

### Decisão 58: A conta é a chave da cota, desde já

**Contexto:** a frente 7 vai escolher a conta de cada sessão quando a cota acabar (M11).

**Escolha:** `conta` = `claude:<pasta>` com a pasta do `CLAUDE_CONFIG_DIR` da sessão normalizada (absoluta, minúsculas, `/`), ou `claude:~/.claude` quando não há; `codex:<CODEX_HOME>` da mesma forma. `cotas: Map<conta, CotaDaConta>`; leitura de uma conta nunca toca outra. O retrato manda a lista inteira; hoje a faixa mostra a conta de cada provedor com leitura mais recente.

**Contrato para a frente 7:** `CotaDaConta { provedor, conta, plano: string | null, cincoHoras: JanelaDeCota, semana: JanelaDeCota }`, em `estado.uso.cotas`. Quando a frente 7 abrir sessões com `CLAUDE_CONFIG_DIR` ou `CODEX_HOME` próprios, as leituras já chegam separadas, sem mudança aqui.

**Consequências:** tokens continuam sem conta (DEFINE, fora do escopo).

---

### Decisão 59: Ritmo e gatilhos

**Escolha:**
- O tick do motor (`estado.ts:569`, a cada 250 ms) chama `uso.passo(agora, janelaVisivel)`; o serviço só trabalha quando passou o seu ritmo: **5 s com a janela visível, 30 s em segundo plano** (o mesmo esquema de `RITMOS`, `estado.ts:64`).
- `Stop` e `SubagentStop` de uma sessão do app chamam `uso.marcar(claudeSessionId)`: a próxima passada vem em até 1 s, só para os arquivos daquela sessão (S3, SC4).
- Statusline: processada na chegada; o retrato sai no próximo tick (SC5).
- Ligações: refeitas quando o registro é relido (`registroSujo`) ou o catálogo muda (`marcarApp`).
- O retrato só leva `uso` novo quando os números mudaram (o motor já compara o JSON antes de mandar, `estado.ts:429-433`).

**Alternativa rejeitada:** observar arquivos (`fs.watch`) em `~/.claude/projects`: 58 pastas e milhares de eventos por minuto com várias sessões, e no Windows o `fs.watch` recursivo perde eventos; o `stat` dos arquivos ligados a cada 5 s é barato.

---

### Decisão 60: Custo estimado (Q1)

**Contexto:** com assinatura, custo em US$ não é cobrado (F9), mas é o peso de cada modelo na cota: na tabela do Orca, Fable 5.2 custa o dobro do Opus 5.5 por token (mapa 2.3).

**Escolha (Q1, opção b):** `shared/precos.ts` com a tabela por modelo em US$ por milhão (entrada, saída, cache lido, cache gravado 5 min, cache gravado 1 h; Codex: entrada, entrada em cache, saída), partindo dos valores do Orca e **conferida no build** na página de preços da Anthropic e da OpenAI, com a data da conferência no arquivo. Fórmula do Claude como a do Orca: `entrada×p.entrada + saida×p.saida + cacheLido×p.cacheLido + cacheGravado5m×p.cacheGravado + cacheGravado1h×p.cacheGravado1h`, dividido por 10⁶. Preço de contexto longo (a tabela do Orca tem limite em alguns modelos, ex.: Haiku 5.5 acima de 100 mil tokens) vale por resposta: o serviço soma `porModelo` separado por faixa de entrada total da resposta (`entrada + cacheLido + cacheGravado`), com os limites fixos de `precos.ts` (`LIMITES_DE_CONTEXTO = [100_000, 200_000]`), e a fórmula usa o preço da faixa. Calculado na hora (nada de custo gravado em `uso.json`), rotulado "≈ US$ 4,20 (preço de API)". Modelo fora da tabela: "sem preço" e `parcial`.

Decidido pelo Marcus em 24/11/2026 (D-018): Q1 (b), tokens e custo "equivalente a preço de API". `precos.ts` é criado; modelo fora da tabela mostra "sem preço" e marca `parcial`.

**Consequências:** a tabela precisa de manutenção quando sair modelo novo; até lá, "sem preço" deixa claro.

---

### Decisão 61: Onde aparece (Q2)

**Escolha (Q2, opção a):**
- **Faixa do topo** (`FaixaDeStatus`, `App.tsx:11`): dois chips, "Claude 5h 12% · sem 90%" e "Codex 5h 3% · sem 44%", com classe `alerta` a partir de 80% em qualquer janela; ao passar o mouse, a tabela da Decisão 57 (reset, idade, conta, plano). "sem dado" aparece por extenso no chip.
- **Painel da task** (`PainelDaTask.tsx`): bloco "Consumo" acima dos workers: total (tokens e, com Q1 b, custo), por papel (orquestrador, workers, subagentes, conversa sem task), por modelo; em cada worker da lista, uma linha "consumo: …" com o modelo usado e, com S2, a marca quando difere do pedido. "lendo…" enquanto a primeira leitura não acabou; "parcial" quando há parte sem transcrição.
- **Fluxo** (`app/src/shared/fluxo.ts`): a dica do node do worker ganha a linha de consumo; o node não muda de tamanho.

Decidido pelo Marcus em 24/11/2026 (D-018): Q2 (a), faixa do topo + bloco no painel da task + dica no Fluxo. Sem aba nova.

**Alternativa rejeitada:** mostrar na statusline dos terminais do app (quebra M13).

---

## Manifesto de arquivos

Ordem de construção. Todos em `app/`. U1 é a única unidade.

| # | Arquivo | Ação | Função | Agente | Depende de | Contrato |
|---|---|---|---|---|---|---|
| 0 | (sondas do primeiro passo) | Conferir | A-U4 e A-U8 antes de escrever código | (geral) | - | Resultado no relatório do build |
| 1 | `src/shared/uso.ts` | Criar | Tipos e regras puras (Decisões 53, 54, 56, 57, 58) | (geral) | 0 | `Tokens`, `ConsumoDaTask`, `CotaDaConta`, `JanelaDeCota`, `UsoNoRetrato` |
| 2 | `src/shared/uso.test.ts` | Criar | AT-U01, U03, U07, U13, U14, U16, U17 em unidade | @test-generator | 1 | - |
| 3 | `src/shared/precos.ts` e `precos.test.ts` | Criar (Q1 b) | Tabela e `custoDe`; AT-U23 | (geral) | 1 | `custoDe(modelo, tokens)` |
| 4 | `src/main/uso/leitor.ts` e `leitor.test.ts` | Criar | `lerNovasLinhas` (linha incompleta, arquivo trocado) | (geral) | - | - |
| 5 | `src/main/uso/arquivos.ts` e `arquivos.test.ts` | Criar | `arquivosDaSessao`, `rolloutsRecentes`, `metaDoRollout`, `citacoes` | (geral) | 4 | - |
| 6 | `src/main/uso/varredura.ts` | Criar | Entrada da thread: lê, interpreta, devolve respostas compactas | (geral) | 1, 4 | Mensagens `{ ler: ArquivoALer[] }` → `{ lidos: ArquivoLido[] }` |
| 7 | `src/main/uso/__fixtures__/` | Criar | Transcrições com duplicata, linha quebrada e incompleta, subagentes (`subagents/` e `workflows/`), rollout com compactação e com `rate_limits`, JSONs de statusline (com e sem `rate_limits`, só `seven_day`) | @test-generator | - | - |
| 8 | `src/main/uso/ligacoes.ts` e `ligacoes.test.ts` | Criar | Decisões 51 e 56 (ligação do Codex); AT-U05, U06, U08, U21 em unidade | (geral) | 1, 5 | `Ligacao` |
| 9 | `src/main/uso/servico.ts` e `servico.test.ts` | Criar | Estado, ritmo, duplicata, somas, cotas, `uso.json`; AT-U02, U12, U15, U18 em unidade | (geral) | 1, 6, 8 | `criarServicoDeUso(deps)`: `passo`, `marcar`, `lerStatusline`, `retrato`, `gravar`, `fechar` |
| 10 | `scripts/statusline.cjs` | Criar | Repassa ao canal, sem imprimir | (geral) | - | Mensagem `{ tipo: 'statusline', terminal, ficha, conta, dados }` |
| 11 | `src/main/terminais/ganchos.ts` e `ganchos.test.ts` | Mudar | `montarSettings(node, gancho, statusline)` com `statusLine`; teste roda o `statusline.cjs` de verdade e confere que a saída padrão fica vazia | (geral) | 10 | - |
| 12 | `src/main/canal/servidor.ts` e `servidor.test.ts` | Mudar | Tipo `statusline` com a ficha; ficha errada recusada | (geral) | - | `aoStatusline(terminal, dados)` |
| 13 | `src/main/terminais/sessoesDoApp.ts` e `sessoesDoApp.test.ts` | Mudar | `deps.aoStatusline`; `deps.aoParar(claudeSessionId)` no `Stop`/`SubagentStop` | (geral) | 12 | - |
| 14 | `src/shared/protocolo.ts` | Mudar | `Estado.uso: UsoNoRetrato` | (geral) | 1 | - |
| 15 | `src/main/estado.ts` e `estado.test.ts` | Mudar | O tick chama `uso.passo`; o retrato leva `uso`; registro relido e catálogo mudado refazem as ligações | (geral) | 9, 14 | - |
| 16 | `src/main/index.ts` | Mudar | Cria o serviço (`uso.json` em `userData`), passa o caminho do `statusline.cjs` a `gravarSettings`, liga `aoStatusline`/`aoParar`, grava ao sair | (geral) | 9, 11, 13, 15 | - |
| 17 | `src/renderer/src/App.tsx` | Mudar | Chips de cota na `FaixaDeStatus` (Q2) | (geral) | 14 | - |
| 18 | `src/renderer/src/telas/PainelDaTask.tsx` | Mudar | Bloco Consumo e linha por worker (Q2, S2) | (geral) | 14 | - |
| 19 | `src/shared/fluxo.ts` (e teste) | Mudar | Dica do node do worker com o consumo | (geral) | 14 | - |
| 20 | `src/renderer/src/estilo.css` | Mudar | Chips e bloco | (geral) | 17, 18 | - |
| 21 | `scripts/aceite.mjs` | Mudar | Modo `uso`: contagem independente de 5 transcrições reais (SC1), hash de `~/.claude/settings.json` antes e depois (AT-U10), busca de credencial e rede nos módulos novos (AT-U20) | (geral) | 9 | `npm run aceite -- uso` |

**Total:** 9 arquivos novos de código (mais testes e fixtures), 10 alterados.

## Por que cada agente

| Agente | Arquivos | Motivo |
|---|---|---|
| @test-generator | 2, 7 | Fixtures e casos de borda da regra de duplicata, com amostras reais anonimizadas (só `usage`, ids e horários; sem texto de mensagem) |
| (geral) | o resto | Código do app em TypeScript, no padrão dos módulos vizinhos; sem especialista de Electron no projeto |

---

## Padrões de código

### Padrão 1: a resposta do Claude (`shared/uso.ts`)

```typescript
export type TokensClaude = { entrada: number; saida: number; cacheLido: number; cacheGravado5m: number; cacheGravado1h: number }
export type RespostaLida = { hash: string; ts: number; modelo: string; tokens: TokensClaude }

const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)

export function chaveDaResposta(l: { message?: { id?: unknown }; requestId?: unknown; uuid?: unknown }): string | null {
  const id = typeof l.message?.id === 'string' ? l.message.id : null
  if (id) return typeof l.requestId === 'string' ? `msg:${id}:${l.requestId}` : `msg:${id}`
  return typeof l.uuid === 'string' ? `uuid:${l.uuid}` : null
}

/** Linha da transcrição → resposta, ou nulo (não é resposta, é `<synthetic>`, ou não tem chave). */
export function respostaDoClaude(linha: unknown): RespostaLida | null {
  const l = linha as { type?: unknown; timestamp?: unknown; message?: { model?: unknown; usage?: Record<string, unknown> } }
  if (l?.type !== 'assistant') return null
  const modelo = typeof l.message?.model === 'string' ? l.message.model : ''
  if (!modelo || modelo === '<synthetic>') return null
  const chave = chaveDaResposta(l as never)
  if (!chave) return null
  const u = l.message?.usage ?? {}
  const gravado = n(u.cache_creation_input_tokens)
  const umaHora = Math.min(n((u.cache_creation as Record<string, unknown> | undefined)?.ephemeral_1h_input_tokens), gravado)
  return {
    hash: hashCurto(chave),
    ts: Date.parse(String(l.timestamp)) || 0,
    modelo,
    tokens: { entrada: n(u.input_tokens), saida: n(u.output_tokens), cacheLido: n(u.cache_read_input_tokens), cacheGravado5m: gravado - umaHora, cacheGravado1h: umaHora }
  }
}
```

### Padrão 2: duplicata no serviço (Decisão 53)

```typescript
function aplicar(arquivo: EstadoDoArquivo, r: RespostaLida, contadasPorOutros: Set<string>): TokensClaude | null {
  const recente = arquivo.recentes.find(([h]) => h === r.hash)
  if (recente) {
    const extra = diferencaPositiva(r.tokens, recente[1]) // campo a campo, max(0, novo - contado)
    recente[1] = maior(recente[1], r.tokens)
    return extra
  }
  if (contadasPorOutros.has(r.hash)) return null
  arquivo.chaves.push(r.hash)
  arquivo.recentes.push([r.hash, r.tokens])
  if (arquivo.recentes.length > RECENTES_POR_ARQUIVO) arquivo.recentes.shift() // 64
  return r.tokens
}
```

### Padrão 3: a statusline muda (`scripts/statusline.cjs`)

```javascript
// Statusline das sessões do app (Decisão 55): repassa a cota ao canal e NÃO imprime nada (M13).
const net = require('node:net')
const sair = () => process.exit(0)
setTimeout(sair, 300).unref?.()
const { ORQ_APP_CANAL: canal, ORQ_APP_TERMINAL: terminal, ORQ_APP_FICHA: ficha, CLAUDE_CONFIG_DIR: conta = '' } = process.env
if (!canal || !terminal || !ficha) sair()
let entrada = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (p) => { entrada += p })
process.stdin.on('end', () => {
  let j
  try { j = JSON.parse(entrada) } catch { return sair() }
  const dados = { session_id: j.session_id, version: j.version, model: j.model?.id, rate_limits: j.rate_limits }
  const s = net.createConnection(canal, () => s.end(`${JSON.stringify({ tipo: 'statusline', terminal, ficha, conta, dados })}\n`, sair))
  s.on('error', sair)
})
```

### Padrão 4: a thread (`main/uso/servico.ts`)

```typescript
import { Worker } from 'node:worker_threads'
import caminhoDaVarredura from './varredura?modulePath' // electron-vite (F20)

function thread(): Worker {
  atual ??= new Worker(caminhoDaVarredura)
  clearTimeout(desligar)
  desligar = setTimeout(() => { void atual?.terminate(); atual = null }, 60_000)
  return atual
}
```

### Padrão 5: diferença do Codex (Decisão 56)

```typescript
export function deltaDoCodex(anterior: TokensCodex | null, atual: TokensCodex): { soma: TokensCodex; base: TokensCodex } {
  if (!anterior) return { soma: atual, base: atual }
  const d = subtrair(atual, anterior)
  // Compactação (F16): o acumulado caiu. Não conta negativo; o atual vira a base.
  if (Object.values(d).some((v) => v < 0)) return { soma: ZERO_CODEX, base: atual }
  return { soma: d, base: atual }
}
```

---

## Fluxos

```text
Consumo de um worker do app
1. Worker responde; o gancho Stop chega pelo canal → sessoesDoApp → uso.marcar(claudeSessionId)
2. Tick seguinte (≤ 1 s): stat dos arquivos da sessão (principal + subagents/**); cresceu → vai à thread
3. Thread lê do deslocamento até o último '\n', devolve respostas compactas
4. Serviço aplica duplicata, soma em porModelo do arquivo, marca sujo
5. consumoDasTasks(): arquivo → sessão → worker (chave do WorkerDaTask) → task; orquestrador por taskEmFoco
6. Retrato com estado.uso; painel e Fluxo redesenham; uso.json gravado em até 10 s

Cota do Claude
1. Claude Code termina uma resposta numa sessão do app → roda statusline.cjs com o JSON
2. Script manda { tipo: 'statusline', conta, dados } pelo canal e sai sem imprimir
3. servidor.ts confere a ficha → sessoesDoApp → servico.lerStatusline(conta, dados)
4. Sem rate_limits: nada muda. Com: cada janela presente vira leitura; ausente vira "a sessão não informou"
5. Próximo tick: retrato com a cota; chips mudam

Cota do Codex
1. A cada passo: stat dos rollouts de hoje e de ontem; trecho novo → thread
2. Último token_count com rate_limits (maior timestamp) → leitura da conta codex:~/.codex

App reaberto
1. carregar(uso.json): arquivos, ligações, cotas → retrato na hora (SC6)
2. Primeiro passo: stat de cada arquivo; só os que cresceram são lidos, do deslocamento salvo
```

---

## Como cada teste de aceite é verificado

| AT | Como |
|---|---|
| AT-U01 | `uso.test.ts`/`servico.test.ts` com fixture de 3 linhas da mesma chave (saída 10, 10, 412) + 1 resposta; total = as duas respostas, saída 412 na primeira |
| AT-U02 | `servico.test.ts`: dois arquivos ligados à mesma task com a mesma chave; conta uma vez, em qualquer ordem de leitura |
| AT-U03 | `leitor.test.ts` + `servico.test.ts`: linha sem `requestId`, sem `message.id` (usa `uuid`), JSON quebrado, última linha sem `\n`; depois o teste completa a linha e lê de novo: conta uma vez |
| AT-U04 | `arquivos.test.ts`: fixture com `subagents/agent-a.jsonl` e `subagents/workflows/wf_x/agent-b.jsonl`; `servico.test.ts`: `subagentes` = soma dos dois. No app: `npm run aceite -- uso` compara com a contagem independente numa transcrição real com subagentes |
| AT-U05 | No app: task real com orquestrador e dois workers (um aberto com `--modelo claude-haiku-5-5`, outro `claude-opus-5-5`, briefs curtos); conferir no painel; `aceite -- uso` imprime a contagem independente de cada transcrição e o build compara com a tela |
| AT-U06 | No app: worker que roda `/clear` e responde de novo; painel soma as duas; em unidade, `ligacoes.test.ts` com `sessoesAnteriores` |
| AT-U07 | `uso.test.ts` (`taskEmFoco`) e `servico.test.ts` com eventos de A e B intercalados; A + B + sem task = total da sessão |
| AT-U08 | `ligacoes.test.ts` com conversa de `sessionId` existente e worker do Orca citando `orq/tasks/<t>/`; no app, uma task antiga conduzida no Orca (há várias no registro), com o Orca aberto e fechado |
| AT-U09 | No app: abrir uma conversa, mandar uma mensagem; em ≤ 3 s, chip com 5 h e semana; na mesma sessão, `/usage`; anotar as duas leituras no relatório |
| AT-U10 | `aceite -- uso` grava o SHA-256 de `~/.claude/settings.json` antes e depois de abrir e fechar sessões; `ganchos.test.ts` confere `statusLine` no arquivo gerado; com um terminal do Orca aberto, o chip do Orca muda depois de uma resposta lá |
| AT-U11 | `ganchos.test.ts` roda o `statusline.cjs` com um JSON de verdade e confere saída padrão vazia; no app, `npm run aceite:terminal` passa e a tela do terminal (retrato do espelho) não tem linha nova no rodapé |
| AT-U12 | `servico.test.ts` sem `uso.json` e sem leitura: `janelaNaTela` → `semDado` com o motivo; no app, apagar `uso.json` (com o app fechado) e abrir |
| AT-U13 | `uso.test.ts` com relógio falso passando do `zeraEm` |
| AT-U14 | `servico.test.ts`: leitura válida, depois statusline sem `rate_limits` (nada muda), depois só `seven_day` (5 h vira "a sessão não informou") |
| AT-U15 | `servico.test.ts` com o rollout de fixture (cópia de F18, só os campos de `token_count`); sem pasta `~/.codex` falsa, "sem dado" |
| AT-U16 | `uso.test.ts` (`deltaDoCodex`) com uma queda no meio; `ligacoes.test.ts` com dois rollouts na mesma pasta, um 10 min antes do worker |
| AT-U17 | `servico.test.ts`: duas statuslines, uma com `conta: 'C:/x'` e outra com `''` |
| AT-U18 | No app: anotar números, Sair pelo ícone, abrir; o log `[orquestrador] uso:` mostra bytes lidos por arquivo, só o trecho novo; `servico.test.ts` com `carregar` + `passo` sem crescimento lê 0 bytes |
| AT-U19 | No app, com o Orca fechado (`orca` fora do ar): conversa nova, resposta, chips e painel funcionam |
| AT-U20 | `aceite -- uso` busca em `src/main/uso/**`, `scripts/statusline.cjs` e `src/shared/uso.ts`: `credentials`, `auth.json`, `fetch(`, `require('http`, `from 'node:http`, `node:https`, `account list`; esperado 0 ocorrências |
| AT-U21 | `ligacoes.test.ts` e `servico.test.ts`: registro com `transcricao` para arquivo inexistente → "sem transcrição", `parcial: true` |
| AT-U22 | `servico.test.ts` com arquivo gerado de 50 MB: o tempo da linha principal por passo fica abaixo de 20 ms (a leitura é da thread); no app, o log do tick não acusa atraso |
| AT-U23 | `precos.test.ts` e `servico.test.ts` ("sem preço" e `parcial`) |

---

## Primeiro passo do build (antes de escrever código)

1. **A-U4:** gravar um `--settings` de teste com uma statusline que só anota em arquivo o `process.env` (só os nomes `ORQ_APP_*` e `CLAUDE_CONFIG_DIR`) e o JSON recebido, num terminal do app de desenvolvimento, e mandar uma mensagem. Confere também se o `rate_limits` chega e em que formato. Sem as variáveis, o desenho muda: o script passa a identificar o terminal pelo `session_id` (o app já sabe o `claudeSessionId` de cada terminal) e a conta fica a padrão.
2. **A-U8:** abrir um worker Codex de teste pelo app e ler o começo do arquivo de sessão: `session_meta.cwd`, `timestamp` e o primeiro `user_message`. Se o pedido não vier igual, a pista de M9 fica só em pasta + horário.
3. Anotar no relatório do build as versões do Claude Code e do Codex usadas.

---

## Integrações

| Sistema | Como | Autenticação |
|---|---|---|
| Claude Code | Arquivos `.jsonl` (leitura) e statusline por `--settings` da sessão | Nenhuma |
| Codex CLI | Arquivos de sessão (leitura) | Nenhuma |
| Orca | Nenhuma nesta frente (Q3 a) | - |
| Rede | Nenhuma | - |

---

## Impacto em schema

Sem banco. Arquivo novo `<userData>/uso.json`:

| Chave | Conteúdo |
|---|---|
| `versao` | `1`; versão diferente → relê tudo |
| `arquivos` | Por caminho: `deslocamento`, `tamanho`, `mtimeMs`, `sessao`, `subagente`, `tipo` (`claude`/`codex`), `porModelo`, `chaves` (hashes), `recentes`, `respostas` (só orquestrador), `baseCodex` (só Codex) |
| `citacoes` | Por caminho: tasks e conversas citadas no primeiro pedido |
| `ligacoes` | `Ligacao[]` (Decisão 51) |
| `cotas` | `CotaDaConta[]` com as leituras cruas (não as janelas calculadas) |

Nenhum campo novo no catálogo, nos eventos ou nas conversas. Desfazer: apagar `uso.json`.

---

## Estratégia de testes

| Tipo | Escopo | Arquivos | Ferramenta |
|---|---|---|---|
| Typecheck | `app/` | - | `npm run typecheck` |
| Unidade | Regras, leitor, arquivos, ligações, serviço, ganchos, canal, sessões, fluxo | `*.test.ts` dos itens 2 a 19 | `vitest` (`npm run test`) |
| Aceite | Contagem independente, settings global intacto, sem credencial nem rede | `scripts/aceite.mjs` | `npm run aceite -- uso` |
| Regressão do terminal | Estado pela tela com a statusline nova | - | `npm run aceite:terminal` |
| No app | AT-U05, U06, U08, U09, U18, U19 | - | Passo a passo no relatório do build |

---

## Tratamento de erros

| Erro | Como aparece | Tenta de novo? |
|---|---|---|
| Thread caiu | Log `[orquestrador] uso: thread caiu (…)`; os números ficam os últimos; a próxima passada cria outra. Três quedas seguidas → o bloco mostra "leitura de uso parada" | Sim, até três |
| Arquivo ligado sumiu | "sem transcrição", `parcial` | A cada passo (barato: um `stat`) |
| Arquivo encolheu | Contribuição apagada e relida do zero | Sim |
| Linha que não é JSON | Ignorada e contada no log por arquivo | Não |
| `uso.json` corrompido | Vira `uso.json.bak`; relê tudo; log | - |
| Statusline com JSON que não é objeto, ficha errada | Recusado pelo canal, como o gancho | Não |
| Sem `node` no PATH (`settings` nulo, `index.ts:144`) | Sem statusline: cota do Claude "sem dado (o app não achou o node)" | Ao reabrir |

---

## Segurança

- Nenhuma credencial é lida nem guardada; nenhuma chamada de rede (M14, AT-U20).
- O script da statusline manda ao canal só `session_id`, `version`, `model.id`, `rate_limits` e a pasta de configuração: nada do texto da conversa, do `cwd` nem do custo.
- O canal continua exigindo a ficha do terminal (Decisão 16); uma statusline de fora do app (sem `ORQ_APP_*`) sai sem fazer nada.
- `uso.json` guarda números, horários, ids de sessão, caminhos e nomes de modelo; nenhum texto de mensagem. As citações guardam só ids de task e de conversa.

---

## Riscos e pontos ainda não testados

| Risco | Efeito | Mitigação |
|---|---|---|
| A statusline não herda `ORQ_APP_*` (A-U4) | Cota do Claude não chega | Primeiro passo do build; reserva pelo `session_id` |
| O formato do `.jsonl` ou do rollout muda numa versão | Consumo some ou erra | Parser tolerante; `aceite -- uso` compara com contagem independente; versões anotadas |
| `output_tokens` provisório em alguma versão (F8) | Saída subestimada | Regra do maior valor; SC1 contra `/usage` |
| Pista de texto liga a task errada (worker do Orca que cita outra task no primeiro pedido) | Consumo na task errada | Só o primeiro pedido; a pasta `orq/tasks/<t>/` é específica; só transcrições criadas no período da task |
| Cota do Codex mistura contas do Orca | Número de outra conta | Documentado na Decisão 56; separa na frente 7 |
| Frente 4 muda `GANCHOS_DO_APP` ao mesmo tempo | Conflito em `ganchos.ts` | Mudanças em chaves diferentes (`hooks` x `statusLine`); integrar depois da frente 4 |
| Primeira leitura de muitas tasks antigas | Minutos de thread ocupada | Em segundo plano; tasks abertas primeiro, concluídas depois |

---

## Desvios do build

Resultado do passo 0 e o que o build mudou neste desenho (detalhe e evidência no [BUILD_REPORT](../reports/BUILD_REPORT_TRACKER_DE_USO.md)):

- **A-U4 confirmada** (a statusline do `--settings` recebe `ORQ_APP_*`); **A-U8 em parte**: no Codex interativo o primeiro pedido vem como `response_item` do usuário, não como `user_message`; `metaDoRollout` aceita as duas formas, e sem pedido vale pasta + hora.
- Um tipo `Tokens` só para Claude e Codex; a thread fica em `main/uso/thread.ts` (o `?modulePath` não existe nos testes); leitura de até 4 MiB por ida à thread; contexto longo pelo limite de cada modelo na tabela (`|longo` na chave).
- Cota do Codex sem leitura: os 10 arquivos mais recentes (o mais recente pode não ter `token_count`).
- "Parcial" só quando nenhuma sessão do worker (ou do orquestrador da conversa) foi achada: o Claude Code só grava a transcrição na primeira mensagem.
- Faixa do topo: "sem." no chip e, abaixo de 1600 px, saem os itens opcionais e o total de sessões.
- Worker movido: o consumo vai inteiro para a task atual. Pista 4 sem id: só transcrição que cita a conversa e nenhuma task.
- Linha maior que a leitura (retrabalho R5): a ida de 4 MiB para no primeiro fim de linha depois do limite (a linha que o cruza é lida inteira); linha com uso acima de 16 MiB é atravessada sem montar, conta à parte (`longas`) e deixa a task parcial; citação e `metaDoRollout` leem o começo linha a linha até o pedido (orçamento de 1 MiB), não uma janela fixa de 64 KiB.

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 24/11/2026 | Claude (worker) | Versão inicial: Passo 0 pela documentação (Context7) e arquivos reais, Decisões 50 a 61, Q1 a Q3 desenhadas pela recomendação |
| 1.1 | 24/11/2026 | Claude (worker do build) | Q1 a Q3 decididas pelo Marcus (D-018) pela recomendação; marcadores trocados nas Decisões 55, 60 e 61; `precos.ts` deixa de ser condicional |
| 1.2 | 24/11/2026 | Claude (worker do build) | Passo 0 feito e "Desvios do build" registrados |

## Próximo passo

`/workflow:build .claude/sdd/features/DESIGN_TRACKER_DE_USO.md`, começando pelo primeiro passo.
