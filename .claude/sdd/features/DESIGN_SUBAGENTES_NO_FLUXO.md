# DESIGN: Subagentes no Fluxo

> Desenho técnico da frente 4: os ganchos `SubagentStart`/`SubagentStop` das sessões do app viram uma lista de subagentes por sessão, completada pelo `.meta.json` da transcrição, e o Fluxo desenha cada subagente como node filho da sessão que o disparou.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | SUBAGENTES_NO_FLUXO |
| **Data** | 24/11/2026 |
| **Autor** | Claude (worker da task `proxima-etapa-do-app-seis-frentes`) |
| **DEFINE** | [DEFINE_SUBAGENTES_NO_FLUXO.md](./DEFINE_SUBAGENTES_NO_FLUXO.md) (v1.0, com Q1 a Q4 ao Marcus) |
| **Etapa anterior** | [DESIGN_MODELO_POR_WORKER.md](./DESIGN_MODELO_POR_WORKER.md). As Decisões 13 a 41 continuam valendo; as deste documento começam na 42 |
| **Repositório / Camada** | `orquestrador` / `app/` (gancho, estado por gancho, sessões do app, protocolo, Fluxo). Skill `orq` e `orq.mjs` não mudam |
| **Status** | Construído (Q1 a Q4 respondidas pela recomendação em D-015). A revisão 1.1 registra os desvios do build ([relatório](../reports/BUILD_REPORT_SUBAGENTES_NO_FLUXO.md)) |
| **Quem faz o build** | `/workflow:build` no modelo `claude-opus-5-5`, em `feat/orquestrador-app`, com typecheck e o passo a passo no app |

As quatro perguntas do DEFINE (Q1 a Q4) não ganham marcador novo aqui: este documento desenha a recomendação de cada uma, e a resposta do Marcus muda só constantes e um ramo de `app/src/shared/fluxo.ts` (ver Decisão 48).

---

## Passo 0: as provas

Fontes: documentação atual do Claude Code pelo Context7 (`/websites/code_claude`), consultada em 24/11/2026, e transcrições reais em `~/.claude/projects` (Claude Code 2.1.331 na máquina, `claude --version`).

| # | Fato | Fonte |
|---|---|---|
| F1 | `SubagentStart` dispara "when a subagent begins execution" e traz, além dos campos comuns, `agent_id` ("unique identifier for the subagent") e `agent_type` (o nome que o matcher filtra: `general-purpose`, `Explore`, `Plan`, nome de agente próprio ou de plugin) | code.claude.com/docs/en/hooks, "SubagentStart input" e "Matcher patterns"; code.claude.com/docs/en/sub-agents, "Project-level hooks for subagent events" |
| F2 | O `SubagentStart` **não** traz descrição, `tool_use_id` nem o pai. A descrição só existe no `tool_input.description` da chamada da ferramenta `Agent` | Mesmas páginas (campos listados); `SubagentStartHookInput` em code.claude.com/docs/en/agent-sdk/python tem só `hook_event_name`, `agent_id`, `agent_type`; o `tool_input` da chamada real tem `description`, `model`, `subagent_type`, `prompt` (transcrição `d7f35633-….jsonl` do orquestrador) |
| F3 | `SubagentStop` traz `agent_id`, `agent_type`, `agent_transcript_path` (a transcrição do subagente "stored in a nested `subagents/` folder"), `last_assistant_message` (a resposta final inteira) e `stop_hook_active`; `transcript_path` continua sendo o da sessão-pai. Também dispara para agentes internos (sugestão de prompt, `/btw`), com `agent_type` vazio numa sessão sem `--agent`. Matcher omitido ou `*` pega esses também | code.claude.com/docs/en/hooks, "SubagentStop" |
| F4 | Ganchos de ferramenta (`PreToolUse`, `PostToolUse` etc.) também disparam **dentro** do subagente, com os mesmos ganchos configurados, e o evento traz `agent_id` e `agent_type` do subagente. O `session_id` é o da sessão-pai | code.claude.com/docs/en/hooks, "Hook locations" e "Common input fields"; agent-sdk/hooks: "`agent_id` and `agent_type` are populated when the hook fires inside a subagent" |
| F5 | `PreToolUse` traz `tool_use_id` ("unique identifier for this tool use"), que liga `PreToolUse` e `PostToolUse` da mesma chamada | agent-sdk/python, `PreToolUseHookInput`; agent-sdk/hooks, "Tool use ID" |
| F6 | Subagente em segundo plano: o resultado da ferramenta `Agent` volta na hora, com `toolUseResult = {isAsync: true, status: "async_launched", …}` e o texto "agentId: <id>". 662 chamadas assim nas transcrições do Marcus. Em primeiro plano, volta no fim com `status: "completed"`, `agentId`, `agentType`, `resolvedModel`, `totalDurationMs`. Ou seja: o `PostToolUse` do `Agent` **não** marca o fim no segundo plano; o `SubagentStop` marca | `~/.claude/projects/C--Users-<usuario>-Documents-Projetos-orquestrador/d7f35633-….jsonl` (linha com `tool_use_id` `toolu_01RfpZ…`); `~/.claude/projects/C--Users-<usuario>-Documents-GuildDND/00a270c0-….jsonl` (primeiro plano, `toolu_01JCdQ…`) |
| F7 | A transcrição guarda cada subagente em `<pasta do projeto>/<session_id>/subagents/agent-<agentId>.jsonl`, com um `agent-<agentId>.meta.json` ao lado: `{"agentType","description","toolUseId","spawnDepth","requestShape":"background"\|"foreground","model","pickedEffortModel","finished":true}`; o neto (`spawnDepth` 2) tem também `parentAgentId`. Nas linhas do `.jsonl` do subagente, `isSidechain: true` e `agentId`. Não documentado | 605 `.meta.json` em `~/.claude/projects/*/*/subagents/` (594 `background`, 11 `foreground`, 596 `spawnDepth` 1, 9 `spawnDepth` 2); 34 sem `finished`, logo o arquivo é gravado antes do fim e completado nele |
| F8 | Agentes de `Workflow` ficam em `subagents/workflows/wf_<id>/`, um nível abaixo | 29 `.meta.json` nessa forma, em `~/.claude/projects/c--Users-<usuario>-Documents-Projetos-outro-projeto/a943d46d-…/subagents/workflows/` |
| F9 | Claude Code observa os arquivos de configuração e recarrega ganchos em sessão aberta | code.claude.com/docs/en/settings, "When edits take effect". Não diz se vale para o arquivo do `--settings`; irrelevante aqui (ver "Depois do build") |

**O que não foi provado**, por não poder abrir sessão de agente: se o `SubagentStart` chega ao app em primeiro e em segundo plano (A-S5); se agentes de `Workflow` disparam `SubagentStart` (A-S6); em que instante o `.meta.json` aparece em relação ao `SubagentStart` (A-S4); se o `SubagentStart` também dispara para agentes internos. O build começa por isso (passo 0 do build, abaixo).

---

## Visão geral

```text
 claude (terminal do app) ── --settings ganchos.json: + SubagentStart, + SubagentStop
   │  stdin do gancho
   ▼
 app/scripts/gancho.cjs ── SubagentStop: tira last_assistant_message (M11) ── canal local
   ▼
 sessoesDoApp.ts ── aplicarGancho(id, evento)
   ├─ efeitoDoGancho(): ferramenta com agent_id não muda o estado da sessão (M7)
   └─ subagentes(id) = aplicarAosSubagentes(lista, evento, agora)        [shared/subagentes.ts, puro]
         SubagentStart → { id, tipo, descricao: da chamada pendente, estado: trabalhando }
         SubagentStop  → terminou
         PreToolUse Agent → chamada pendente { toolUseId, tipo, descricao, de: agent_id }
   ├─ completarPelaTranscricao(): agent-<id>.meta.json → descricao e pai certos  [main/terminais/subagentes.ts]
   ├─ atualizarSubagentes() no tick do motor: trabalhando + meta "finished" → terminou (reserva)
   ├─ aoEncerrar(): trabalhando → interrompido
   └─ paraSessao(): Sessao.subagentes  (encerrada: lida uma vez da pasta subagents/ e guardada)
   ▼  retrato
 shared/fluxo.ts ── montarFluxo(): node de subagente embaixo da sessão (ou do subagente pai),
   │                 recolhe terminados (Q1) e excesso (Q3) em nodes de grupo
   ▼
 Fluxo.tsx ── node menor, rótulo "terminou"/"interrompido", clique abre a sessão-pai
```

---

## Componentes

| Componente | Função | Onde |
|---|---|---|
| Gancho | Repassa `SubagentStart`/`SubagentStop`; corta a resposta final do `SubagentStop` | `app/scripts/gancho.cjs` |
| Lista de ganchos e estado da sessão | Liga os dois eventos novos; ferramenta de subagente não muda estado | `app/src/shared/estadoPorGancho.ts` |
| Subagentes (puro) | Tipo `SubagenteDaSessao`, redutor de eventos, mescla com metadados, limites | `app/src/shared/subagentes.ts` (novo) |
| Subagentes (arquivos) | Pasta `subagents/` a partir da transcrição; ler um `.meta.json` ou todos | `app/src/main/terminais/subagentes.ts` (novo) |
| Sessões do app | Guarda a lista por terminal, chama o redutor, completa pela transcrição, marca interrompido, entrega no retrato | `app/src/main/terminais/sessoesDoApp.ts` |
| Protocolo | `Sessao.subagentes` | `app/src/shared/protocolo.ts`; Orca em `app/src/main/orca/sessoes.ts` |
| Fluxo | Nodes de subagente e de grupo, tamanhos, posição | `app/src/shared/fluxo.ts`, `app/src/renderer/src/telas/Fluxo.tsx`, `estilo.css` |

---

## Requisito → arquivo e função

| Req. | Arquivo | Função ou tipo que muda |
|---|---|---|
| M1 | `app/src/shared/estadoPorGancho.ts` | `GANCHOS_DO_APP`: `{ evento: 'SubagentStart', comMatcher: false }`, `{ evento: 'SubagentStop', comMatcher: false }` (matcher omitido pega todos os tipos) |
| M1 | `app/src/main/terminais/ganchos.ts` | Nenhuma mudança: `montarSettings` já gera a partir da lista |
| M2, M4 | `app/src/shared/subagentes.ts` | `aplicarAosSubagentes(estado, evento, agora)`: `SubagentStart` cria item por `agent_id`; `PreToolUse` com `tool_name` `Agent` (ou `Task`, nome antigo) guarda chamada pendente; o início toma a chamada pendente mais antiga do mesmo tipo |
| M2 (descrição certa) | `app/src/main/terminais/subagentes.ts` | `pastaDosSubagentes(transcricao, claudeSessionId)`, `lerMeta(pasta, agentId)` |
| M2 (descrição certa) | `app/src/shared/subagentes.ts` | `mesclarMeta(item, meta)`: `description` e `parentAgentId` do `.meta.json` vencem o pareamento |
| M2 | `app/src/main/terminais/sessoesDoApp.ts` | `aplicarGancho`: chama o redutor; no `SubagentStart` agenda `completarPelaTranscricao(id, agentId)` (até 8 tentativas, 300 ms de intervalo; eram 5 antes do build, ver revisão 1.1) |
| M3 | `app/src/shared/subagentes.ts` | Redutor: `SubagentStop` com `agent_id` conhecido → `terminou`, `fim = agora` |
| M5 | `app/src/shared/subagentes.ts` | `pai`: `agent_id` do `PreToolUse` do `Agent` que o disparou (F4) ou `parentAgentId` do `.meta.json` (F7) |
| M5 | `app/src/shared/fluxo.ts` | `montarFluxo`: seta do node da sessão, ou do node do subagente pai quando ele está no mapa |
| M6 | `app/src/main/terminais/subagentes.ts` | `lerTodosOsMetas(pasta)`: só `agent-*.meta.json` do primeiro nível, até 200 arquivos, até 64 KiB cada |
| M6 | `app/src/shared/subagentes.ts` | `daTranscricao(metas, sessaoViva)`: `finished` → `terminou`; sem `finished` e sessão encerrada → `interrompido` |
| M6 | `app/src/main/terminais/sessoesDoApp.ts` | `paraSessao`: sessão encerrada lê a pasta uma vez por `claudeSessionId` e guarda; `retomar` parte do que a transcrição tem; `aoEncerrar` marca `trabalhando` → `interrompido` |
| M7 | `app/src/shared/estadoPorGancho.ts` | `EventoDeGancho` ganha `agent_id`, `agent_type`, `tool_use_id`, `tool_input`; `efeitoDoGancho`: `PreToolUse`/`PostToolUse`/`PostToolUseFailure` com `agent_id` → `estado: null`, salvo diálogo (`DIALOGOS`) → `waiting`; `PermissionRequest` segue `waiting`; `SubagentStart`/`SubagentStop` → `estado: null` |
| M8 | `app/src/shared/subagentes.ts` | Redutor ignora `agent_type` vazio e `SubagentStop` sem item |
| M9 | `app/src/main/orca/sessoes.ts` | `subagentes: []` |
| M9 | `app/src/shared/fluxo.ts` | Sessão sem `subagentes` (ou vazia) não gera node; nodes e setas de hoje não mudam |
| M10 | `app/src/shared/fluxo.ts` | `TERMINADOS_VISIVEIS = 3` (Q1 b), `TRABALHANDO_VISIVEIS = 4` (Q3 a); nodes de grupo `grupo-subagentes` |
| M10 | `app/src/shared/subagentes.ts` | `SUBAGENTES_POR_SESSAO = 50`: a lista guarda os 50 mais recentes (os trabalhando nunca saem) |
| M11 | `app/scripts/gancho.cjs` | `SubagentStop`: `delete evento.last_assistant_message` antes de mandar |
| M11 | `app/src/main/terminais/sessoesDoApp.ts` | `atualizarSubagentes()` (nova, chamada no `tick` de `app/src/main/estado.ts:597` junto de `atualizarAproximados`): subagente `trabalhando` há mais de 10 s, no máximo a cada 5 s por sessão, cujo `.meta.json` tem `finished` → `terminou` |
| S1 | `app/src/shared/fluxo.ts` | `dica` do node: tipo, descrição inteira, início e duração |
| S2 | `app/src/shared/fluxo.ts` | `alvo` do node de subagente = sessão-pai, quando aberta. _Atualizado em 28/11/2026: quando a sessão-pai está no retrato, também a do orquestrador achada depois de reabrir o app (revisão do Fluxo, P10)._ |
| S3 | `Fluxo.tsx`, `estilo.css` | `data-tipo="subagente"`: 200 × 60 px, borda tracejada na cor de texto secundária. _Atualizado em 28/11/2026: 200 × 64 px, como o código e o teste usam, e a borda em `--texto-3` (a cor de texto terciária); o node fica em `componentes/NodeDoFluxo.tsx`._ |

---

## Decisões

### Decisão 42: Início e fim pelos ganchos de subagente, não pelo `PreToolUse`/`PostToolUse` do `Agent`

**Contexto.** O app já recebe `PreToolUse` e `PostToolUse` com matcher `*`; daria para não mexer no `--settings`.

**Escolha.** `SubagentStart` e `SubagentStop`, pareados pelo `agent_id`.

**Alternativa rejeitada.** `PreToolUse`/`PostToolUse` do `Agent` pareados pelo `tool_use_id`: no segundo plano o `PostToolUse` volta em milissegundos com "async_launched" (F6) e o fim real nunca chegaria por ele; e 594 dos 605 subagentes do Marcus são de segundo plano (F7).

**Consequência.** O `--settings` muda (ver "Depois do build").

### Decisão 43: Descrição pelo `.meta.json`, com reserva pelo pareamento

**Contexto.** O `SubagentStart` não traz descrição (F2); o `PreToolUse` do `Agent` traz a descrição e o `tool_use_id`, mas não o `agent_id`. Só o `.meta.json` tem os três juntos (F7).

**Escolha.** Duas fontes, na ordem: (1) no `SubagentStart`, o item pega na hora a descrição da chamada pendente mais antiga do mesmo tipo (`tool_input.subagent_type`, ou `general-purpose` sem ele) na mesma sessão; (2) logo depois, o processo de fundo lê `agent-<agent_id>.meta.json` e troca descrição e pai pelos de lá. Sem `.meta.json` em 2,4 s (8 tentativas de 300 ms; eram 1,5 s antes do build, ver revisão 1.1), fica a do pareamento; sem chamada pendente nem `.meta.json`, `descricao: null` e o node mostra só o tipo.

**Alternativas rejeitadas.** Só o pareamento: com três `general-purpose` disparados na mesma resposta, a ordem dos `SubagentStart` não é garantida e as descrições podem trocar (AT-S02). Só o `.meta.json`: formato interno, não documentado; se mudar, todo node fica sem descrição. Ler o `.meta.json` no `gancho.cjs`: o gancho tem 300 ms e não deve tocar disco.

**Consequência.** A descrição certa chega em até ~0,3 s do início, dentro de SC1; se o Claude Code mudar o `.meta.json`, a reserva mantém o node útil.

### Decisão 44: Ferramenta de subagente não muda o estado da sessão-pai

**Contexto.** F4: ferramentas do subagente disparam os ganchos com o `session_id` da sessão-pai. Hoje `PostToolUse` põe a sessão em `working` (`estadoPorGancho.ts:50-53`).

**Escolha.** Com `agent_id` presente: `PreToolUse`, `PostToolUse` e `PostToolUseFailure` devolvem `estado: null`; `PreToolUse` de diálogo (`AskUserQuestion`, `ExitPlanMode`) e `PermissionRequest` continuam `waiting`. O "trabalhando" do subagente aparece no node dele.

**Alternativa rejeitada.** Deixar como está: um revisor em segundo plano manteria o orquestrador "trabalhando" por minutos depois do `Stop`, segurando os avisos fixos e o `worker esperar` (DEFINE, problema 3). Ignorar também o `PermissionRequest` do subagente: o pedido aparece no terminal da sessão e só o Marcus responde; a sessão precisa aparecer "esperando você".

**Consequência.** Muda uma regra da Decisão 14; `estadoPorGancho.test.ts` ganha os casos. A reserva pela tela (`atualizarAproximados`) não é afetada: ela só olha sessões que os ganchos dizem não estar paradas.

### Decisão 45: A lista vive no processo de fundo e vai no retrato; nada é gravado

**Escolha.** `Map<terminal, EstadoDosSubagentes>` em `sessoesDoApp.ts`; `paraSessao` entrega `subagentes` (a lista já limitada a 50). Sessão encerrada: a lista vem da pasta `subagents/` da transcrição atual, lida uma vez e guardada por `claudeSessionId` (sem reler a cada tick de 250 ms).

**Alternativa rejeitada.** Gravar os subagentes no `sessoes.json` ou no `eventos.jsonl` da task: duplica o que o Claude Code já grava, e o catálogo tem limite de tamanho. Uma tela própria lendo a transcrição pelo IPC: o Fluxo já vive do retrato.

**Consequência.** Depois de `/clear`, os subagentes da sessão anterior do Claude Code continuam na lista em memória enquanto o app estiver aberto; ao reabrir, só os da sessão atual aparecem (as anteriores ficam em `sessoesAnteriores`, que o Fluxo não lê). Aceito: o Fluxo é sobre o que está acontecendo.

### Decisão 46: Interrompido em vez de trabalhando eterno

**Escolha.** Três estados: `trabalhando`, `terminou`, `interrompido`. `interrompido` quando a sessão-pai encerra com o subagente trabalhando (`aoEncerrar`), ou quando a transcrição de uma sessão encerrada tem `.meta.json` sem `finished`. No Fluxo, `terminou` usa a lâmpada de "feito" e `interrompido` a de "fechado".

**Alternativa rejeitada.** Só dois estados, tratando o sem fim como `terminou`: mentiria sobre um revisor que morreu no meio.

### Decisão 47: O gancho tira a resposta final do `SubagentStop`

**Contexto.** O canal recusa mensagem acima de 256 KiB (`servidor.ts:6`), e o `SubagentStop` traz a resposta final inteira (F3), que o app não usa.

**Escolha.** `gancho.cjs` faz `delete evento.last_assistant_message` quando `hook_event_name === 'SubagentStop'`. Reserva: `atualizarSubagentes()` fecha pelo `finished` do `.meta.json`.

**Alternativa rejeitada.** Aumentar o limite do canal: abre a porta a mensagens grandes de qualquer origem. Cortar em N caracteres: não há uso para o texto nesta frente. O `Stop` da sessão (que alimenta `ultimaMensagem`) não muda.

### Decisão 48: Como o Fluxo desenha, com as recomendações de Q1 a Q4

**Escolha.**
- Node `subagente`, id `sub:<agent_id>`, título = tipo, texto = descrição (cortada em 90 caracteres) ou "sem descrição", 200 × 60 px; seta do node da sessão (`orquestrador` ou `worker:<chave>`) ou do subagente pai.
- **Q2 (a):** subagentes do orquestrador e dos workers. Uma constante `SESSOES_COM_SUBAGENTES` com os dois papéis.
- **Q1 (b):** por pai, os 3 terminados mais recentes (pelo `fim`) como node; os demais terminados e os interrompidos antigos num node `grupo-subagentes` "N terminados", dica com tipo e descrição de cada um.
- **Q3 (a):** por pai, até 4 trabalhando como node (os mais antigos primeiro); do 5º em diante, um node de grupo "+N trabalhando", com lâmpada "trabalhando".
- **Q4 (a):** só se o passo 0 do build mostrar que agentes de `Workflow` disparam `SubagentStart` e houver um campo que os identifique (o `.meta.json` em `subagents/workflows/wf_*/`, F8, é o candidato): um node por workflow. Sem isso, entram como subagentes comuns, sob a regra de Q3.
- `posicionar` usa o tamanho de cada tipo no dagre (`tamanhoDoNode(tipo)`), e o `fitView` continua enquadrando tudo.

_Atualizado em 28/11/2026 (revisão da aba Fluxo):_
- O node de subagente tem 200 × 64 px (não 60), como `tamanhoDoNode` e o teste usam.
- O id leva o node da sessão, `sub:<agent_id>@<node da sessão>`, como o do workflow; cada sessão mostra os subagentes uma vez só, embaixo do primeiro agente que a tem (o registro pode dar dois workers na mesma sessão).
- `posicionar` não usa mais o dagre: os subagentes de cada agente ficam numa lista vertical, um embaixo do outro e recuados 36 px por nível (o neto embaixo do filho), ligados por um tronco à esquerda; embaixo do worker, e ao lado direito do orquestrador, para não ficarem entre ele e os workers. Numa fileira só, 3 workers com 9 subagentes cada davam 6376 px de largura; agora, 792 px.
- O `fitView` enquadra só ao montar e ao trocar de task, não a cada subagente que entra ou sai (AT-S09 passa a ser o botão de enquadrar dos controles do mapa).
- O "começou há" da dica anda com o relógio da tela (`dicaNoMomento`), sem refazer o mapa.

**Alternativa rejeitada.** Subagentes como linhas dentro do card do worker (sem nodes): mais limpo, mas o Marcus pediu nodes filhos e quer "ver os agentes e subagentes trabalhando" no mapa; e a seta animada do React Flow já mostra quem trabalha.

**Consequência.** Outra resposta do Marcus muda só as duas constantes, a constante de papéis e o ramo do grupo em `fluxo.ts`, mais os testes de `fluxo.test.ts`.

### Decisão 49: Sem mudança para as sessões do Orca

**Escolha.** `orca/sessoes.ts` devolve `subagentes: []`. Ler a pasta `subagents/` das sessões do Orca seria possível (a transcrição é a mesma), mas o brainstorm deixou de fora e não há "trabalhando" confiável sem ganchos (DEFINE, C2).

### Revisão 1.1: desvios do build

O build (relatório em [BUILD_REPORT_SUBAGENTES_NO_FLUXO.md](../reports/BUILD_REPORT_SUBAGENTES_NO_FLUXO.md), passo 0 no Claude Code 2.1.331) mudou cinco pontos deste desenho. As Decisões 42 a 49 continuam valendo com estes complementos.

1. **Tipo `workflow` (Q4 a).** O passo 0 mostrou que os agentes de `Workflow` disparam `SubagentStart`/`SubagentStop` com `agent_type` `workflow-subagent`, e que o `.meta.json` deles fica em `subagents/workflows/wf_<run>/` sem `finished` (o fim está no `journal.jsonl` do run). Então a Q4 (a) foi feita: `SubagenteDaSessao` ganhou `workflow: { id, nome } | null` (o run vem do `PostToolUse(Workflow)` e é confirmado pela pasta do `.meta.json`), o `TipoDeNode` ganhou `workflow` e o Fluxo desenha um node por workflow, com os agentes dele na dica. `lerMeta` e `atualizarSubagentes` olham também a pasta do workflow, e a reserva do fim (M11) usa o `journal.jsonl` no lugar do `finished`.
2. **Pareamento também pelo `PostToolUse(Agent)`.** No segundo plano, o resultado da ferramenta `Agent` (`async_launched`) traz o `agentId` e chega no mesmo milissegundo ou antes do `SubagentStart`. O redutor guarda a chamada com o `agentId` e, quando o início chega, a pega pelo id exato antes de cair no "mais antiga do mesmo tipo" da Decisão 43. Se o item já existe, o resultado corrige descrição e pai. O `.meta.json` continua vencendo.
3. **Oito tentativas de 300 ms para o `.meta.json`**, em vez de cinco: na rodada 1 do passo 0 ele apareceu entre 0,2 e 1,7 s depois do `SubagentStart`, e 5 × 300 ms (1,5 s) não cobriam. As 8 cobrem 2,4 s (`TENTATIVAS_DO_META` em `sessoesDoApp.ts`).
4. **Início e fim lidos do `agent-<id>.jsonl`.** Nas sessões do app, o Claude Code regrava o `.meta.json` quando o subagente termina, e a data de criação dele virava o fim (a dica mostrava "durou 0 s" depois de reabrir). Na leitura da transcrição (M6), início e fim vêm do `agent-<id>.jsonl` do subagente (criado no início, escrito até o fim), com os instantes do `.meta.json` só de reserva. A dica do "interrompido" sem fim conhecido diz só "interrompido", sem "começou há".
5. **`esperaDoSubagente` (complemento da Decisão 44).** O `PermissionRequest` (ou diálogo) de um subagente põe a sessão-pai em `waiting`, mas, pela Decisão 44, as ferramentas dele não mudam o estado: depois da resposta do Marcus a sessão ficava "esperando você", segurando os avisos fixos, até o próximo gancho dela mesma (num subagente em segundo plano depois do `Stop`, só no fim dele). `esperaDoSubagente` em `estadoPorGancho.ts` guarda quem pediu e o estado de antes; a próxima ferramenta desse subagente, ou o `SubagentStop` dele, devolve a sessão a esse estado (`mudarEstado(..., voltaDeSubagente)`, sem um segundo aviso de "worker parou"); um gancho da própria sessão que muda o estado encerra a espera. Limite que fica: comando aprovado e longo só dá `PostToolUse` no fim, e até lá a sessão segue "esperando você" (a reserva pela tela pode corrigir antes). O Claude Code não tem gancho de "pedido respondido".

Fora destes cinco, o build seguiu o manifesto. Também do build, sem mudar decisão: depois de reabrir, a task não tem terminal vivo ligado, e os subagentes do orquestrador vêm do último terminal do app aberto como orquestrador da conversa da task (`sessaoDoOrquestrador` em `fluxo.ts`).

---

## Manifesto de arquivos (ordem de construção)

| # | Arquivo | Ação | O quê | Agente | Depende de |
|---|---|---|---|---|---|
| 0 | (sem arquivo no repositório) | Passo 0 | Gravar os ganchos reais: num terminal do app, com uma cópia local do `gancho.cjs` que também anexa o JSON de cada evento a um arquivo no scratchpad (não commitar), disparar `Agent` em primeiro plano, três em segundo plano no mesmo turno, um neto, `/btw` e um `Workflow` pequeno; anotar a ordem `PreToolUse`/`SubagentStart`, o instante do `.meta.json` e os campos. Resultado vira as amostras de AT-S13 e confirma A-S4 a A-S6 | build | - |
| 1 | `app/src/shared/estadoPorGancho.ts` | Modificar | Campos novos do evento, Decisão 44, `GANCHOS_DO_APP` | build | 0 |
| 2 | `app/src/shared/estadoPorGancho.test.ts` | Modificar | Casos com `agent_id` (ferramenta, diálogo, permissão), `SubagentStart`/`Stop` sem efeito de estado | build | 1 |
| 3 | `app/src/shared/subagentes.ts` | Criar | Tipo, redutor, `mesclarMeta`, `daTranscricao`, limite de 50 | build | 0 |
| 4 | `app/src/shared/subagentes.test.ts` | Criar | Pareamento, paralelos, fim fora de ordem, fim sem início, tipo vazio, neto, meta vencendo o pareamento, interrompido, limite | build | 3 |
| 5 | `app/src/shared/protocolo.ts` | Modificar | `Sessao.subagentes: SubagenteDaSessao[]` | build | 3 |
| 6 | `app/src/main/orca/sessoes.ts` | Modificar | `subagentes: []` | build | 5 |
| 7 | `app/src/main/terminais/subagentes.ts` | Criar | `pastaDosSubagentes`, `lerMeta`, `lerTodosOsMetas` (limites de quantidade e tamanho, erro vira lista vazia) | build | 3 |
| 8 | `app/src/main/terminais/subagentes.test.ts` | Criar | Pasta temporária com `.meta.json` reais anonimizados (com e sem `finished`, neto, arquivo quebrado, pasta `workflows/`) | build | 7 |
| 9 | `app/src/main/terminais/sessoesDoApp.ts` | Modificar | Mapa por terminal, `aplicarGancho`, `completarPelaTranscricao`, `atualizarSubagentes`, `aoEncerrar`, `paraSessao`, `retomar` | build | 1, 3, 7 |
| 10 | `app/src/main/estado.ts` | Modificar | `tick`: chama `app.atualizarSubagentes()` junto de `atualizarAproximados`; tipo da dependência `app` | build | 9 |
| 11 | `app/src/main/terminais/sessoesDoApp.test.ts`, `app/src/main/estado.test.ts` | Modificar | Gancho de subagente chegando pelo canal falso; sessão encerrada marcando interrompido; dublês com `atualizarSubagentes` | build | 9, 10 |
| 12 | `app/scripts/gancho.cjs` | Modificar | Decisão 47 | build | - |
| 13 | `app/src/shared/fluxo.ts` | Modificar | Tipos `subagente` e `grupo-subagentes`, Decisão 48, `tamanhoDoNode`, `posicionar` | build | 5 |
| 14 | `app/src/shared/fluxo.test.ts` | Modificar | Embaixo do worker, embaixo do orquestrador, neto, grupos de Q1 e Q3, task sem subagente idêntica à de hoje, sessão do Orca | build | 13 |
| 15 | `app/src/renderer/src/telas/Fluxo.tsx`, `app/src/renderer/src/estilo.css` | Modificar | Ícone e rótulo dos tipos novos, rótulo "terminou"/"interrompido", tamanho e borda, texto do estado vazio ("o orquestrador, os workers e os subagentes deles") | build | 13 |
| 16 | `README.md` (raiz) | Modificar | Uma linha sobre subagentes no Fluxo e que vale para sessões do app | build | 15 |

---

## Por que cada agente

Um só: o `build-agent` no `claude-opus-5-5`, como nas frentes anteriores. São 16 passos pequenos e encadeados no mesmo processo de fundo e no mesmo `fluxo.ts`; não há lote mecânico independente para a frota.

---

## Padrões de código

### Padrão 1: o redutor (`app/src/shared/subagentes.ts`)

```ts
export type EstadoDoSubagente = 'trabalhando' | 'terminou' | 'interrompido'
export type SubagenteDaSessao = {
  id: string
  tipo: string
  descricao: string | null
  estado: EstadoDoSubagente
  pai: string | null
  inicio: number
  fim: number | null
}
type Chamada = { toolUseId: string; tipo: string; descricao: string | null; de: string | null; em: number }
export type EstadoDosSubagentes = { lista: SubagenteDaSessao[]; chamadas: Chamada[] }

const FERRAMENTAS_DE_AGENTE = new Set(['Agent', 'Task'])
const CHAMADA_VALE_MS = 60_000

export function aplicarAosSubagentes(s: EstadoDosSubagentes, e: EventoDeGancho, agora: number): EstadoDosSubagentes {
  const chamadas = s.chamadas.filter((c) => agora - c.em < CHAMADA_VALE_MS)
  switch (e.hook_event_name) {
    case 'PreToolUse':
      if (!FERRAMENTAS_DE_AGENTE.has(String(e.tool_name)) || !e.tool_use_id) return { ...s, chamadas }
      return { ...s, chamadas: [...chamadas, { toolUseId: e.tool_use_id, tipo: texto(e.tool_input?.subagent_type) ?? 'general-purpose', descricao: texto(e.tool_input?.description), de: e.agent_id ?? null, em: agora }] }
    case 'SubagentStart': {
      if (!e.agent_id || !e.agent_type || s.lista.some((x) => x.id === e.agent_id)) return { ...s, chamadas }
      const i = chamadas.findIndex((c) => c.tipo === e.agent_type)
      const chamada = i >= 0 ? chamadas.splice(i, 1)[0] : null
      const item = { id: e.agent_id, tipo: e.agent_type, descricao: chamada?.descricao ?? null, estado: 'trabalhando', pai: chamada?.de ?? null, inicio: agora, fim: null } as const
      return { lista: limitar([...s.lista, item]), chamadas }
    }
    case 'SubagentStop':
      return { chamadas, lista: s.lista.map((x) => (x.id === e.agent_id && x.estado === 'trabalhando' ? { ...x, estado: 'terminou', fim: agora } : x)) }
    default:
      return { ...s, chamadas }
  }
}
```

### Padrão 2: estado da sessão com `agent_id` (`estadoPorGancho.ts`)

```ts
const doSubagente = typeof evento.agent_id === 'string' && evento.agent_id !== ''
case 'PostToolUse':
case 'PostToolUseFailure':
  efeito.estado = doSubagente ? null : 'working'
  break
case 'PreToolUse':
  efeito.estado = DIALOGOS.has(String(evento.tool_name)) ? 'waiting' : doSubagente ? null : 'working'
  break
case 'SubagentStart':
case 'SubagentStop':
  break // não mudam o estado da sessão (Decisão 44)
```

### Padrão 3: arquivos (`app/src/main/terminais/subagentes.ts`)

```ts
/** <pasta do projeto>/<sessão>.jsonl → <pasta do projeto>/<sessão>/subagents (F7). */
export function pastaDosSubagentes(transcricao: string | null, claudeSessionId: string | null): string | null {
  if (!transcricao || !claudeSessionId || !/^[0-9a-f-]{36}$/i.test(claudeSessionId)) return null
  return join(dirname(transcricao), claudeSessionId, 'subagents')
}
// agentId só com [a-z0-9]: o nome do arquivo nunca sai da pasta.
export function lerMeta(pasta: string, agentId: string): MetaDoSubagente | null
export function lerTodosOsMetas(pasta: string): { agentId: string; meta: MetaDoSubagente }[]
```

---

## Fluxos

**Subagente em segundo plano do orquestrador (AT-S01, S02, S07).** `PreToolUse(Agent)` → chamada pendente; `SubagentStart` → item `trabalhando` com a descrição pareada → retrato → node; ~0,3 s depois o `.meta.json` confirma descrição e pai. `PostToolUse(Agent)` volta "async_launched": efeito normal na sessão. O orquestrador termina o turno → `Stop` → sessão `done`. O subagente roda `Bash`: `PreToolUse`/`PostToolUse` com `agent_id` → sessão continua `done`. `SubagentStop` → item `terminou`.

**Reabrir o app (AT-S04, S05).** O app sai: `aoEncerrar` marca os `trabalhando` como `interrompido` (só em memória). Ao abrir: catálogo tem a sessão encerrada com `transcricao` e `claudeSessionId` → `paraSessao` lê a pasta `subagents/` uma vez → `finished` → `terminou`; sem `finished` → `interrompido`. "Retomar" a sessão: a lista parte da transcrição e os ganchos novos somam a ela.

---

## Como cada teste de aceite é verificado

| AT | Como |
|---|---|
| AT-S01 | No app, task real; pedir o `Explore`; cronometrar node aparecer e virar "terminou" (≤ 2 s cada); conferir a descrição com a do `.meta.json` |
| AT-S02 | Pedir três `general-purpose` em segundo plano com `sleep` diferentes no prompt (ex.: "rode `sleep 5`", "`sleep 40`", "`sleep 60`" e responda OK); conferir três nodes com descrições certas e fins na ordem real. Teste de unidade com os três `SubagentStart` em ordem trocada (amostras do passo 0) e `.meta.json` corrigindo |
| AT-S03 | `worker abrir` com brief que pede um `Explore`; conferir a seta de `worker:<chave>` ao subagente. Unidade em `fluxo.test.ts` |
| AT-S04 | Depois de AT-S02, "Sair" pelo ícone, abrir; Fluxo com três "terminou". Unidade em `subagentes.test.ts` (`daTranscricao`) e `main/terminais/subagentes.test.ts` |
| AT-S05 | Subagente com `sleep 120`; "Sair" no meio; abrir; node "interrompido". Unidade: `aoEncerrar` e meta sem `finished` |
| AT-S06 | Abrir o Fluxo de uma task do Orca e de uma task do app sem subagente; comparar com captura de antes do build; log sem erro. Unidade: `montarFluxo` com e sem `subagentes` dá os mesmos nodes e setas de hoje |
| AT-S07 | Subagente em segundo plano com `sleep 30` e depois `Read`; orquestrador termina o turno; lista e Fluxo mostram o orquestrador "parado" nos 30 s. Unidade em `estadoPorGancho.test.ts` e `sessoesDoApp.test.ts` (aviso fixo entregue com subagente trabalhando) |
| AT-S08 | Brief de worker pedindo um subagente em primeiro plano que roda um comando fora das permissões; worker "esperando você". Unidade: `PermissionRequest` com `agent_id` → `waiting` |
| AT-S09 | Pedir 12 subagentes curtos em lotes de 6; Fluxo com orquestrador e workers visíveis e grupos "N terminados" e "+N trabalhando". Unidade com 12 itens |
| AT-S10 | Usar `/btw` numa sessão do app; nenhum node. Unidade: `agent_type` vazio e `SubagentStop` sem início ignorados |
| AT-S11 | Subagente que devolve ~400 KB de texto (ex.: "repita esta linha 20.000 vezes"); node "terminou" em ≤ 2 s. Unidade: `gancho.cjs` com evento grande gera mensagem menor que o limite |
| AT-S12 | Subagente que dispara outro; neto embaixo do filho. Unidade com `parentAgentId` e com `PreToolUse` de `agent_id` |
| AT-S13 | `npm run check` com as amostras gravadas no passo 0 (anonimizadas, sem caminho com nome de usuário) |

---

## Integrações

| Com | Como | Muda? |
|---|---|---|
| Claude Code (ganchos) | `--settings` com dois eventos a mais | Sim, na lista |
| Claude Code (transcrição) | Leitura de `subagents/*.meta.json` | Novo, só leitura |
| Canal local | O mesmo tipo `gancho` | Não |
| Motor (`estado.ts`) | `tick` chama uma função a mais | Sim, uma linha |
| Skill `orq`, `orq.mjs`, registro da task | - | Não |

## Impacto em schema

Nenhum. `sessoes.json` e `eventos.jsonl` não mudam. `Sessao` (retrato, só em memória e na ponte) ganha `subagentes`.

## Estratégia de testes

Unidade (Vitest, `npm run check`): redutor, estado com `agent_id`, leitura de metadados, Fluxo, sessões do app com canal falso. As amostras de evento vêm do passo 0, anonimizadas. Aceite manual no app (AT-S01 a S12), com o passo a passo no relatório de build. `npm run aceite:terminal` continua passando (regressão).

## Tratamento de erros

| Caso | O que acontece |
|---|---|
| `.meta.json` ausente, quebrado ou maior que 64 KiB | Ignorado; fica o pareamento ou `descricao: null`; nada no log além de uma linha por sessão |
| Pasta `subagents/` inexistente (sessão sem subagente, Codex) | Lista vazia |
| `SubagentStop` sem início, `agent_type` vazio | Ignorado |
| Mensagem de gancho acima do limite | Já tratada pelo canal; a reserva de `atualizarSubagentes` fecha o subagente |
| Mais de 50 subagentes numa sessão | Os terminados mais antigos saem da lista em memória |

## Segurança

- O caminho da pasta vem da transcrição informada pelo gancho (já aceita hoje em `aplicarGancho`) e do `claudeSessionId` validado como UUID; o `agent_id` só entra no nome do arquivo se casar com `^[a-z0-9]+$`. Nada sai de `~/.claude/projects`.
- Texto vindo do subagente (tipo, descrição) é só exibido como texto no React (sem HTML), cortado em 90 caracteres no node e 300 na dica.
- Nenhuma tecla é digitada e nenhum comando é aceito por causa de subagente. O canal e as fichas não mudam.

## Depois do build: o que reabrir

- **Reinstalar a skill: não.** Nada em `plugin/skill/orq` muda; o aviso de skill desatualizada não aparece.
- **Reabrir o app: sim.** O `ganchos.json` do `--settings` é regravado a cada abertura (`app/src/main/index.ts:144`), e o `gancho.cjs` usado é o da pasta do app.
- **Sessões: reabrir ou retomar.** As sessões do app morrem quando o app sai (A-S7); as que forem retomadas ("Retomar", `--resume`) ou abertas depois já recebem os ganchos novos. Pela documentação o Claude Code recarrega ganchos de arquivos de configuração que mudam (F9), mas não há sessão do app que sobreviva à troca do app para isso importar. Sessões do Orca: nada muda.

## Riscos e pontos ainda não testados

| Risco | Efeito | Mitigação |
|---|---|---|
| `.meta.json` muda de formato ou de lugar | Descrição e reabertura pioram | Reserva pelo pareamento; reabertura mostra o que der; teste com amostra real acusa |
| `SubagentStart` não dispara em algum caso (A-S5) | Subagente invisível | Passo 0 do build; se faltar, completar pela `PostToolUse(Agent)` com "agentId:" no resultado (F6) |
| Agentes internos disparam `SubagentStart` com `agent_type` preenchido | Node estranho | Passo 0 confere; filtro por tipo conhecido se preciso |
| Workflows grandes (A-S6, Q4) | Muitos nodes | Grupo de Q3 limita a 4 + 1 por pai |
| O `Stop` da sessão com resposta acima de 256 KiB (já existente) | Sessão presa em "trabalhando" até a reserva pela tela | Fora desta frente; a Decisão 47 não mexe no `Stop` |

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 24/11/2026 | Claude (worker) | Versão inicial: Passo 0 com F1 a F9, Decisões 42 a 49, manifesto de 16 passos |
| 1.1 | 24/11/2026 | Claude (worker) | Desvios do build registrados (revisão 1.1): tipo `workflow`, pareamento também pelo `PostToolUse(Agent)`, 8 tentativas do `.meta.json`, instantes lidos do `.jsonl`, `esperaDoSubagente`; status passou a construído |

## Próximo passo

Build feito e aprovado na avaliação independente (ver o relatório). Antes do build, o próximo passo era: respostas do Marcus a Q1 a Q4 do DEFINE e, com elas, `/workflow:build .claude/sdd/features/DESIGN_SUBAGENTES_NO_FLUXO.md`, começando pelo passo 0.
