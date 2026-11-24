# O CLI do Orca visto de um app de fora

> **Propósito**: o que o build do app Orquestrador (Electron, fora do Orca) aprendeu sobre o `orca.exe`. Vale para qualquer programa que fale com o Orca só pelo CLI.
> **MCP Validated:** 2026-11-23
> **Fontes**: passo 0 e testes do build do ORQUESTRADOR_APP em 23/11/2026, Orca 1.4.271, Claude Code 2.1.330; `orca <comando> --help`.

Todas as linhas abaixo são **Testado 23/11/2026**, salvo marca em contrário.

## Formas das respostas (`--json`)

| Comando | O que importa em `result` |
|---|---|
| `agent list` | `agents[]`: `orcaSessionId`, `kind` (`terminal`/`chat`), `agent`, `state` (`working`, `blocked`, `waiting`, `done`), `worktreeId` (`<repoId>::<caminho>`), `workspace`, `repo`, `hostId`, `paneKey`, `title`, `lastAssistantMessage`, `updatedAt`. Não traz quando o estado começou |
| `terminal list` | `terminals[]`: `handle` (`term_...`), `tabId`, `leafId`, `writable`, `connected`, `worktreePath`, `agentIdentity` |
| `repo list` | `repos[]`: `id`, `path`, `displayName`, `kind` (`git`/`folder`). O `id` é o prefixo do `worktreeId` das sessões |
| `agent read <id> --limit n` | `entries[]`: `kind: message`, `role` (`user`/`assistant`), `text`, `tools[].name`; `state` do último turno. Textos longos vêm cortados com "(truncated)" |
| `terminal read --screen` | `terminal.tail[]`: as linhas da tela como aparecem |
| `terminal send ... --enter --wait-submit 3` | `send.accepted` e `send.prompt.stages` (`input_accepted`, `turn_started`) |
| `agent launch --agent claude --worktree path:<pasta> --surface terminal --prompt <texto>` | `outcome.handle` e `outcome.paneKey`; o pedido chega junto com a abertura |
| `agent show orca_session_id:<id>` | `places[]`: onde a sessão está aberta (cada lugar com `paneKey`, `state`, `title`...). Vazio para sessão fechada **e** para sessão adormecida |
| `terminal close --terminal <handle>` | `close.ptyKilled`, que **não** confirma nada: veio `false` com o processo já morto. Sem `--tab` fecha só o painel; com `--tab`, a aba inteira |
| `orchestration worker-show --dispatch <id>` | `terminal`: o handle do terminal do worker. Funciona de qualquer pasta |
| `status` | `runtime.appVersion` |

## Ligações

| Ligar | Como | Situação |
|---|---|---|
| Sessão e terminal | `paneKey` da sessão = `tabId:leafId` do terminal | 11 de 16 casaram; as 5 restantes eram de workspaces adormecidos (sem terminal vivo, `agent read` ainda lê) |
| Sessão recém-aberta | `agent launch` já devolve `handle` e `paneKey`; guardar até o `terminal list` trazer | Testado |
| Conversa do plugin e sessão do CLI | O `sessionId` gravado pelo plugin **não** é o `orcaSessionId` do CLI. O `terminalId` gravado pelo plugin é o mesmo `handle` do `terminal list` | Testado com a task CAT-03 |
| `orcaSessionId` e id da sessão do Claude Code | **Não são o mesmo**, nem no formato `claude_<uuid com _>` (`claude_da36f0cd…` é a sessão `7ad952b4…`). O CLI não expõe a ligação; ela só existe no banco interno do Orca. Ver "Trazer uma sessão para fora do Orca" | Testado 23/11/2026 (passo 0 de DESIGN_ORQUESTRADOR_SAIR_DO_ORCA) |
| Sessão recém-aberta pelo `agent launch` | O `agent list` mostra primeiro um `orcaSessionId` provisório e troca pelo definitivo quando o Claude Code sobe. Ache a sessão pelo `paneKey` e só guarde o id depois disso | Testado 23/11/2026 (aceite de sair do Orca) |
| Worker e task | O orquestrador já grava `dispatch` no evento `worker-iniciado`; `worker-show` dá o terminal | Testado com um dispatch encerrado (terminal liberado) |
| Etiqueta `[orq:<task>]` | Não chega pelo CLI: o título da sessão é o que o Claude Code gera, não a primeira linha da tarefa despachada | Nenhuma das 16 sessões trazia a etiqueta |

## Trazer uma sessão para fora do Orca

Testado 23/11/2026 (passo 0 do DESIGN_ORQUESTRADOR_SAIR_DO_ORCA e aceite `app/test/aceite/sair-do-orca.test.ts`).

| Passo | Como | Por quê |
|---|---|---|
| Id da sessão do Claude Code | `agent read orca_session_id:<id> --limit 100`: pegue a mensagem mais antiga do usuário e a última do agente; em `~/.claude/projects/<pasta do workspace>/*.jsonl` fica o arquivo que **termina** com a última do agente e **contém** a do usuário (cortada pelo Orca, vale o começo) | Só comando público e arquivo do próprio Claude Code. Um `grep` simples achou também a transcrição de outra sessão que citava o texto. Nas 5 sessões reais, bateu com o banco interno do Orca em menos de 1 s cada |
| Sessão sem conversa | `agent read` responde `agent_no_transcript` | Não há o que retomar |
| Fechar | `terminal close --terminal <handle>`, sem `--tab` | O processo do Claude Code sai em menos de 0,6 s; a transcrição fica completa |
| Confirmar o fechamento | O handle sumiu do `terminal list` **e** o `agent show` voltou com `places` vazio | `ptyKilled` não confirma; `places` vazio sozinho também não (adormecida tem `places` vazio) |
| Retomar fora do Orca | `claude --resume <id>` na pasta da sessão | O Orca não reabre a sessão fechada. A primeira mensagem recria o cache (243 mil tokens, US$ 1,95 no passo 0) |
| Permissões | O Orca abre o Claude Code com `--dangerously-skip-permissions` | Quem retoma fora dele decide o modo; o app retoma sem o bypass |

## Responder pedidos do agente

- Uma pergunta com opções (AskUserQuestion) deixa a sessão em `waiting`. Na tela: régua `────`, título, pergunta, `❯ 1. Azul` com uma linha de descrição embaixo de cada opção, e o rodapé `Enter to select`.
- Enviar só o dígito (`terminal send --text 2`, sem `--enter`) escolheu a opção 2 e a sessão continuou. Sem Enter.
- Pedido de permissão não foi capturado: as sessões rodam em "bypass permissions". **Não testado** neste build; o design de 23/11 registrou que `1` permitiu.

## Custo

| Medida | Valor |
|---|---|
| Uma chamada (`agent list`, `terminal list`, `agent read`, `repo list`) | 250 a 360 ms |
| Ciclo da janela visível (lista a cada 2 s, terminais a cada 6 s, conversa a cada 1,5 s) por 60 s | CLI 1,2 a 1,8% de um núcleo; o extra no Orca ficou dentro do ruído (base de 9 a 13%) |

## Do lado do Electron

| Armadilha | O que fazer |
|---|---|
| `npm install` do `electron` 45 não baixa o binário (o pacote não traz script de instalação) | `node node_modules/electron/install.js` |
| Preload em janela com `sandbox: true` | Pacote sem `"type": "module"` para o preload sair em CommonJS; configs do Vite em `.mts` |
| Notificação do Windows em desenvolvimento | `app.setAppUserModelId(process.execPath)`; a documentação do Electron avisa que pode exigir atalho no Menu Iniciar. Ver o BUILD_REPORT para o resultado |
