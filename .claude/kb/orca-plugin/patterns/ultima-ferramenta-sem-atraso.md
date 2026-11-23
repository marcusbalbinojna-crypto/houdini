# Observar a última ferramenta de cada agente sem atrasar ninguém

> **Propósito**: mostrar "o que cada agente está fazendo" usando o hook `agent.tool.after`, que o Orca não espera.
> **MCP Validated:** 2026-11-23
> **Fontes**: `orq-probe/src/worker.ts` (teste de 23/11/2026, Claude Code); BRAINSTORM §5 e decisão 8; DESIGN (Decisão 9, Segurança); `references/host-api.md` (Hooks).

## Quando usar

- Lista "Agentes agora" com estado, tempo e última ferramenta.
- Qualquer observação que não precise decidir nada. Para negar ou mudar uma chamada, o hook certo é o `before`, com o custo descrito em [eventos-e-hooks](../concepts/eventos-e-hooks.md).

## Manifesto

```json
"contributes": { "hooks": [{ "event": "agent.tool.after" }] },
"capabilities": [{ "kind": "workspace:read" }, { "kind": "agent:read" }, { "kind": "storage:own" }]
```

Hooks pedem `engines.orca >=1.4.248`. O worker precisa ser `trusted-worker`.

## Implementação (testado 23/11/2026, Claude Code)

```ts
import * as path from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'

type Visto = { at: number; agent: string; terminalId?: string; tool: string; what: string }
let recentes: Visto[] | null = null

// Só o nome do arquivo ou uma descrição curta: nunca a entrada nem a saída inteira.
function resumo(input: unknown): string {
  const i = (input ?? {}) as Record<string, unknown>
  const pega = (...chaves: string[]) => {
    for (const k of chaves) if (typeof i[k] === 'string' && i[k]) return String(i[k])
    return ''
  }
  const arquivo = pega('file_path', 'path', 'notebook_path')
  if (arquivo) return path.basename(arquivo)
  return pega('description', 'pattern', 'query', 'subagent_type', 'skill', 'url').slice(0, 70)
}

async function lembrar(orca: OrcaWorkerApi, v: Visto) {
  if (!recentes) {
    const guardado = await orca.storage.get('activity')
    recentes = Array.isArray(guardado) ? (guardado as Visto[]) : []
  }
  recentes = [...recentes, v].slice(-80)
  await orca.storage.set('activity', recentes)
}

export function observar(orca: OrcaWorkerApi) {
  orca.hooks.on('agent.tool.after', (e) => {
    // Retorna na hora: o Orca não espera este hook, então nenhum agente fica mais lento.
    void lembrar(orca, { at: Date.now(), agent: e.agent, terminalId: e.terminalId,
      tool: e.tool, what: resumo(e.input) }).catch(() => undefined)
  })
}
```

## Juntar ao retrato dos agentes

```ts
const { workspaces } = await orca.host.call('workspace.list', { includeStatus: true })
for (const ws of workspaces) {
  if (!ws.status || ws.status.state === 'inactive') continue
  const { agents } = await orca.host.call('agents.list', { workspaceId: ws.id })
  for (const a of agents) {
    const ultima = (recentes ?? []).filter((v) => v.terminalId && v.terminalId === a.terminalId).at(-1)
    // linha: a.title, a.state, a.stateStartedAt, ultima?.tool, ultima?.what
  }
}
```

Montar a lista de 16 agentes levou menos de 300 ms (testado). A ligação entre agente e ferramenta é pelo `terminalId`.

## Configuração

| Ajuste | Valor | Descrição |
|--------|-------|-----------|
| Histórico | 80 entradas | Valor do plugin de teste |
| Resumo | 70 caracteres | Nome de arquivo ou descrição curta |
| `onError` | `pass` (padrão) | É observação; falha não deve parar nada |

## Limites conhecidos

| Limite | Situação |
|--------|----------|
| Só existe para sessões observadas desde que o plugin foi ligado | Consequência do DESIGN, Decisão 9 |
| Claude Code confirmado; Codex e Antigravity | Não testado |
| Subagentes | Não testado |
| Agentes em SSH ou WSL | Hooks de ferramenta ainda não os cobrem (documentado) |
| Guardar em `storage` ou só em memória | O DESIGN se contradiz: a Decisão 3 diz "só na memória", a tabela de capacidades diz que `storage:own` guarda a última ferramenta entre reinícios |

## Veja também

- [eventos-e-hooks](../concepts/eventos-e-hooks.md)
- [worker](../concepts/worker.md)
