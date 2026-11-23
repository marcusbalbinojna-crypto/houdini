# Iniciar o agente e só depois digitar o pedido

> **Propósito**: abrir uma sessão (nova ou retomada) e entregar o pedido, já que o `prompt` do `agent.launch` não chegou.
> **MCP Validated:** 2026-11-23
> **Fontes**: DESIGN ("O que os testes do design provaram", Decisões 4 e 7, Padrões 2 e 3); `orq-probe/src/worker.ts`; `references/host-api.md`.

## Quando usar

- Abrir o agente orquestrador num projeto com o pedido do usuário.
- Avisar uma sessão existente (por exemplo "decisão respondida") com uma linha.
- Retomar uma sessão fechada pelo id e então avisar.

## O que o teste mostrou (23/11/2026, Orca 1.4.271)

| Passo | Resultado |
|-------|-----------|
| `agent.launch` abre a sessão em segundo plano | Passou |
| `prompt` no `agent.launch` | **Não chegou**: a sessão abriu vazia e ficou vazia por mais de 1 minuto |
| `terminal.sendText` com `enter: true` | Passou: o agente respondeu em 3 s, em sessão recém-aberta e em sessão parada |
| `agents.list` | "trabalhando" logo após a mensagem, "parado" (`done`) ao terminar, com `sessionId` |
| `agent.resume` pelo id | Reabriu com a conversa anterior |
| `terminal.close` do terminal aberto pelo plugin | Passou |

A documentação diz que o `prompt` "é enviado quando o agente está pronto". Documentação e teste divergem; vale o teste.

## Implementação

```ts
// plugin/src/orquestrador.ts
import type { OrcaWorkerApi } from 'orca/worker'

export async function iniciar(orca: OrcaWorkerApi, workspaceId: string, pedido: string) {
  // Sem `prompt`: não chega.
  const { terminalId } = await orca.host.call('agent.launch', { workspaceId, agent: 'claude' })
  await lembrar(orca, terminalId)                       // só digitamos onde abrimos
  await esperarPronto(orca, workspaceId, terminalId)
  await orca.host.call('terminal.sendText', { terminalId, text: pedido, enter: true })
  return terminalId
}

export async function retomar(orca: OrcaWorkerApi, workspaceId: string, sessionId: string) {
  const { terminalId } = await orca.host.call('agent.resume', { workspaceId, agent: 'claude', sessionId })
  await lembrar(orca, terminalId)
  return terminalId
}

async function lembrar(orca: OrcaWorkerApi, terminalId: string) {
  const antes = (await orca.storage.get('opened')) as string[] | null
  await orca.storage.set('opened', [...new Set([...(antes ?? []), terminalId])])
}

export async function digitar(orca: OrcaWorkerApi, terminalId: string, text: string) {
  const abertos = ((await orca.storage.get('opened')) as string[] | null) ?? []
  if (!abertos.includes(terminalId)) throw new Error('terminal não foi aberto por este plugin')
  return orca.host.call('terminal.sendText', { terminalId, text, enter: true })
}
```

## Esperar a sessão ficar pronta (esboço, não testado)

O DESIGN define "pronta" como o terminal aparecer em `agents.list` com `state: 'done'`. O teste enviou o texto com a sessão já aberta; a detecção em si não foi exercitada. Esboço com prazo curto (o ideal é ouvir `agent.status.changed`, também não testado):

```ts
async function esperarPronto(orca: OrcaWorkerApi, workspaceId: string, terminalId: string, ms = 30000) {
  const fim = Date.now() + ms
  while (Date.now() < fim) {
    const { agents } = await orca.host.call('agents.list', { workspaceId })
    if (agents.some((a) => a.terminalId === terminalId && a.state === 'done')) return
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error('a sessão não ficou pronta em 30 s')
}
```

## Configuração

| Ajuste | Valor | Descrição |
|--------|-------|-----------|
| `agent` | `'claude'` | Único agente testado |
| `enter` | `true` | Aperta Enter após o texto |
| Tamanho do texto | uma linha curta | Texto longo no terminal é frágil (DESIGN, Decisão 4); aponte para um arquivo |

## Exemplo de uso

```ts
await iniciar(orca, workspaceId, 'Use a skill orq. Projeto orquestrador. Retomar a task cat03.')
```

## Não testado

- Digitar com o agente no meio de um turno (esperado: entra na fila do Claude Code; o aviso é idempotente).
- Codex e Antigravity com `agent.launch`.

## Veja também

- [worker](../concepts/worker.md)
- [eventos-e-hooks](../concepts/eventos-e-hooks.md)
