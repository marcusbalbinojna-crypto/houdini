# Plugin do Orca: Referência Rápida

> Tabelas de consulta. Código nos padrões; porquê nos conceitos. Orca 1.4.271, API de plugin 1.10.
> **MCP Validated:** 2026-11-23

Marcas: **Testado** = rodou em 23/11/2026; **Só doc.** = documentado, não testado.

## Preciso de X, use Y

| Preciso de | Use | Capacidade | Situação |
|------------|-----|------------|----------|
| Listar projetos (id e caminho) | `project.list` | `workspace:read` | Testado |
| Listar workspaces com estado | `workspace.list({ includeStatus: true })` | `workspace:read` | Testado |
| Listar agentes de um workspace | `agents.list({ workspaceId })` | `agent:read` | Testado |
| Ser avisado quando o estado muda | evento `agent.status.changed` | `agent:read` | Só doc. |
| Iniciar um agente | `agent.launch({ workspaceId, agent })` | `agent:launch` | Testado |
| Pedido inicial junto do `agent.launch` | parâmetro `prompt` | `agent:launch` | Não chegou; use `terminal.sendText` |
| Digitar numa sessão | `terminal.sendText({ terminalId, text, enter: true })` | `terminal:send` | Testado |
| Ler a tela de um terminal | `terminal.read({ terminalId, maxLines })` | `terminal:read` | Testado |
| Retomar sessão pelo id | `agent.resume({ workspaceId, agent, sessionId })` | `agent:launch` | Testado |
| Fechar terminal que o plugin abriu | `terminal.close({ terminalId })` | `terminal:send` | Testado |
| Levar o usuário a um terminal | `terminal.focus({ terminalId })` | `workspace:write` | Só doc. |
| Última ferramenta de cada agente | hook `agent.tool.after` | (hook no manifesto) | Testado, só Claude Code |
| Contador na barra de status | `contributes.statusBarItems` + `statusBar.update` | nenhuma | Só doc. |
| Aba pedir dados ao worker | `orca.plugin.request(nome, input)` | nenhuma | Testado |
| Worker responder à aba | `orca.panels.handle(nome, fn)` | nenhuma | Testado |
| Worker empurrar aviso às abas | `orca.panels.post(evento, payload)` | nenhuma | Só doc. |
| Gravar e ler arquivo no projeto | `node:fs` no worker | nenhuma | Testado |
| Guardar dado entre reinícios | `orca.storage.get/set` | `storage:own` | Usado no plugin de teste |
| Ler runs, decisões, tarefas, caixa | CLI `orchestration run-list`, `gate-list`, `task-list`, `inbox` com `--run` | nenhuma | Testado |
| Permitir ou negar permissão de worker | CLI `orchestration approve` / `deny` | opção do Orca | Só doc. |

## Estados de agente

| Fonte | Valores |
|-------|---------|
| `agents.list` e `agent.status.changed` | `working`, `blocked`, `waiting`, `done` |
| `workspace.list` (campo `status.state`) | `working`, `permission`, `done`, `active`, `inactive` |

No texto do projeto: `done` é "parado" e `blocked` é "travado". Distinguir `blocked` de `waiting` não foi testado.

## Onde cada coisa mora

| Tarefa | Aba (editor) | Worker |
|--------|--------------|--------|
| Desenhar | Sim | Não |
| Falar com o Orca (`host.call`) | Só leitura de estado | Sim, único ponto |
| Gravar arquivo, rodar CLI, digitar em terminal | Não | Sim |
| Alterar o documento aberto | Nunca (só marca "não salvo") | Grava o arquivo |

## Armadilhas (resumo)

| Não faça | Faça |
|----------|------|
| `execFile('orca', ...)` no worker | Caminho completo de `resources\bin\orca.exe` |
| Confiar em `APPDATA` no worker | Passar `APPDATA` ao processo filho |
| Comando de orquestração sem `--run` | Sempre `--run <id>` nas leituras |
| `agent.launch` com `prompt` | `agent.launch`, esperar, `terminal.sendText` |
| Pedir o documento antes dos dados | Carregar dados do worker, depois `start()` |
| Hook `agent.tool.before` para observar | Hook `agent.tool.after` |

Lista completa, com data e fonte: `reference/armadilhas-confirmadas.md`.

## Comandos do ciclo

| Passo | Comando |
|-------|---------|
| Validar | `orca plugin validate plugin --json` |
| Carregar | `orca plugin dev load ./plugin --json` (sai com 3 se faltar aprovação) |
| Chamar handler | `orca plugin dev request ./plugin <nome> --data '{}' --json` |
| Capturar aba | `orca plugin shot <chave-ou-pasta> --editor <arquivo> --json` |
| Descarregar | `orca plugin dev unload ./plugin` |

## Documentação relacionada

| Tema | Caminho |
|------|---------|
| Começar | `concepts/worker.md` |
| Índice | `index.md` |
| Não testado | `reference/nao-testado.md` |
