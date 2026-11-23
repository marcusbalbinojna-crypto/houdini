# Eventos e hooks de agente

> **Propósito**: o que cada evento e hook entrega, quem espera por quem e o custo do hook "before".
> **Confiança**: 0.90
> **MCP Validated:** 2026-11-23
> **Fontes**: `references/events.md`, `host-api.md` (Hooks), `recipes.md`; BRAINSTORM §5 e decisão 8; DESIGN (Decisão 9); `orq-probe/src/worker.ts`.

## Visão geral

Eventos avisam que algo mudou (o Orca não espera resposta). Hooks rodam no meio de uma ação do Orca; alguns esperam o plugin. O plugin do orquestrador usa um hook, o `agent.tool.after`, e um retrato por `agents.list`. Os eventos não foram exercitados.

## Eventos do worker (só documentado)

Declare em `contributes.events` (`{ "on": "..." }`, no máximo 5) com a capacidade indicada; `orca.events.on(evento, fn)`.

| Evento | Capacidade | Entrega |
|--------|------------|---------|
| `agent.status.changed` | `agent:read` | `workspaceId` (ou null), `terminalId`, `title`, `state`, `receivedAt`, `sessionId`, `mainAgent` |
| `workspace.created` / `workspace.removed` | `workspace:read` | `workspaceId`, `workspaceListId`, `kind`, `path` |
| `workspace.changed` | `workspace:read` | `context` do workspace em foco; cada novo assinante recebe o atual |
| `editor.typography.changed` | nenhuma | Fonte do editor |

Painéis e abas assinam sem `contributes.events`, com `on(evento)`. Teste sem Orca: `orca plugin dev emit . <evento> --data '{...}'`.

## Hooks (documentado; o `after` foi testado)

Declare em `contributes.hooks` (`{ "event": "...", "onError"?: "pass"|"deny" }`, no máximo 8). Prazo de 2 s por plugin; em erro ou estouro o Orca segue como se o plugin tivesse passado, salvo `onError: "deny"`.

| Hook | Orca espera? | Pode |
|------|--------------|------|
| `agent.tool.after` | **Não** (só observa) | Nada |
| `agent.tool.before` | **Sim, no Claude Code**; os outros agentes só informam | Negar ou mudar `input` |
| `agent.prompt.before` | Sim | Reescrever ou negar o prompt que o Orca envia |
| `agent.launch.before` | Sim | Mudar `command` e `env`, ou negar |
| `terminal.send` | Sim | Reescrever ou negar texto que Orca, CLI **ou plugin** vai digitar |
| `workspace.create.before` / `.after` | before sim, after não | Mudar `name`, `branch`, `base` |
| `editor.save.before` | Sim | Mudar `text` ou negar |

Pessoa digitando nunca passa por hook. Agentes em SSH ou WSL ainda não são cobertos pelos hooks de ferramenta (documentado).

## Custo do hook "before"

O hook `agent.tool.before` faz o Claude Code esperar o plugin a cada ferramenta. Por isso o DESIGN escolheu observar só o **fim** (decisão 8 do BRAINSTORM, Decisão 9 do DESIGN) e rejeitou negar permissão por esse hook (só nega, nunca permite, e a pessoa ainda é perguntada).

## O que o hook "after" entregou

| Fato | Situação |
|------|----------|
| Nome da ferramenta e alvo chegam segundos depois da chamada | Testado 23/11/2026, Claude Code |
| Campos: `agent`, `workspaceId`, `terminalId`, `tool`, `input`, `callId`, `output` | Só documentado |
| Codex e Antigravity | Não testado (a documentação diz que só informam a chamada, e isso aparece no hook `before`) |
| Subagentes | Não testado |

Guarde só o nome da ferramenta e um alvo curto, nunca `input` ou `output` inteiros (DESIGN, Segurança).

## Retrato mais eventos

O worker monta o retrato ao iniciar (`workspace.list` com `includeStatus` e `agents.list` por workspace ativo: menos de 300 ms para 16 agentes, testado) e depois atualiza por `agent.status.changed` (não testado) e pelo hook.

O estado "trabalhando" logo após uma mensagem e "parado" ao terminar, com id de sessão, foi lido em `agents.list` (testado 23/11/2026).

## Erros comuns

### Errado

```ts
// Hook before só para observar: o Claude Code espera o plugin a cada chamada
orca.hooks.on('agent.tool.before', (e) => { registrar(e) })
```

### Certo

```ts
orca.hooks.on('agent.tool.after', (e) => { void registrar(e).catch(() => undefined) })
```

## Relacionados

- [ultima-ferramenta-sem-atraso](../patterns/ultima-ferramenta-sem-atraso.md)
- [worker](worker.md)
