# Terminal próprio do app: Claude Code no node-pty

> **Propósito**: o que o build do ORQUESTRADOR_TERMINAL aprendeu rodando o Claude Code num terminal do próprio app, com os ganchos ligados ao app por um canal local.
> **MCP Validated:** 2026-11-23
> **Fontes**: passo 0 e aceite do build (23/11/2026), Claude Code 2.1.330, Electron 45.4.1, `node-pty` 1.1.0, `@xterm/*` 6.0; documentação de hooks do Claude Code (Context7, code.claude.com/docs/en/hooks).

Tudo abaixo é **Testado 23/11/2026**, salvo marca em contrário.

## Abrir o agente

| Ponto | O que vale |
|---|---|
| `node-pty` | Binário pronto para `win32-x64`, sem compilar; carrega no Electron do app e no Node puro (o aceite roda no vitest) |
| Ambiente | Tirar `CLAUDECODE`, `CLAUDE_CODE_*`, `CLAUDE_PID`, `CLAUDE_EFFORT`, `ORCA_*`: herdar as marcas de outra sessão desliga a transcrição ("Transcript saving is off") |
| `--session-id <uuid>` | Respeitado: o gancho SessionStart devolve o mesmo id |
| Pedido como argumento posicional | Funciona em modo interativo; vira UserPromptSubmit logo depois do SessionStart |
| `--resume <id>` | Reabre a mesma sessão (SessionStart com `source: resume`, mesmo id) e o agente lembra da conversa |
| Enviar texto | Escrever o texto e, ~300 ms depois, o `\r` separado. Junto, o Enter vira parte do texto colado |
| Responder menu | O dígito da opção escolhe (AskUserQuestion); Esc recusa uma permissão |

## Ganchos por `--settings`

- Somam aos ganchos que o usuário já tem (os do Orca rodaram junto, sem atrapalhar).
- Sequência real: `SessionStart` → `UserPromptSubmit` → (`PreToolUse` → `PermissionRequest` → `PostToolUse`)* → `Stop` → `SessionEnd`.
- **O SessionStart chega antes do pedido inicial.** Marcar a sessão como "parada" nele faz um `esperar` devolver na hora, com a última mensagem vazia (aconteceu no aceite). O estado inicial vem de quem abre: com pedido, "trabalhando".
- **"Esperando você" sai do `PermissionRequest`** (0,1 s depois do `PreToolUse`), para permissão de comando e também para AskUserQuestion. O `Notification` com `permission_prompt` só chega depois de ~6 s sem digitação (documentação e teste); serve de reserva.
- `PreToolUse` com `tool_name` AskUserQuestion ou ExitPlanMode também marca "esperando você": vale no modo bypass, em que não há PermissionRequest de comando (só documentado para o bypass).
- `Stop` traz `last_assistant_message` inteira: dispensa ler a transcrição para a última mensagem.
- O gancho do app sai sempre com 0 e em até 300 ms, com ou sem o app no ar.
- **Há turnos que terminam sem gancho:** recusar uma permissão com Esc e interromper com Esc (o `Stop` não dispara). Só a tela mostra.
- **A tela diz se o agente trabalha:** o rodapé mostra `esc to interrupt` só durante o turno, e o spinner redesenha a tela sem parar. Parado é tela quieta, sem esse rodapé, com o campo `❯` desenhado. No modo "auto" do usuário, o rodapé é `⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt`.
- Modo de permissão "auto" aprova sozinho e não abre pedido: para testar permissão, abrir o agente com `--permission-mode default`.

## Canal local

- Pipe nomeado (`\\.\pipe\orquestrador-app-<aleatório>`), uma linha JSON por conexão, ficha aleatória por terminal no ambiente.
- O shell do agente (ferramenta Bash) herda as variáveis do terminal e alcança o pipe: é assim que o `orq.mjs worker` do orquestrador fala com o app.

## Tela

- `@xterm/headless` + `@xterm/addon-serialize` no processo de fundo guardam a tela com cor e rolagem.
- O retrato precisa esperar a escrita pendente (`terminal.write('', callback)`); tirado na hora, sai sem o que acabou de chegar.
- O xterm processa a escrita em fatias de ~12 ms: o retrato pode trazer parte do que chegou depois do marcador. Para não perder nem repetir bytes ao anexar a janela, contar os caracteres processados (callback de cada `write`) e mandar à janela só o que vem depois.
- Texto que o app digita num agente: uma linha, sem teclas de controle (Shift+Tab troca o modo de permissão, Ctrl+C interrompe) e sem começar com `!`, `/` ou `#` (comandos do Claude Code).
- Medido no aceite: terminal na tela 0,9 s depois de "Nova conversa"; tecla no espelho em 29 ms; worker na lista 0,5 s depois do comando.
