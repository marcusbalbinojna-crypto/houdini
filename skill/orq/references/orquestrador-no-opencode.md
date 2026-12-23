# Orquestrador no OpenCode

Vale quando a mensagem que abriu a conversa disser `Você roda no OpenCode` (interruptor experimental do app, um ensaio). O resto da skill vale igual, com estas trocas:

- **Shell no lugar do Bash.** Onde a skill diz "ferramenta Bash", use a ferramenta de shell do OpenCode. Rode o script pelo caminho de sempre, `node ~/.claude/skills/orq/scripts/orq.mjs ...`, sozinho no comando (sem `cd` antes nem `&&` com outro): é o único `node` que roda sem perguntar. Também rodam sem perguntar o `git` (o `push`, o `reset --hard` e o `clean` são negados) e os checks `npm run check`, `npm --prefix app run check` e `npx vitest`. Qualquer outro comando espera o Marcus aprovar na tela: não insista nem contorne.
- **`worker esperar`.** O shell do OpenCode (2.4.3) corta em 2 minutos quando o tempo não é passado e não tem teto acima disso: chame com `timeout: 600000` e mantenha o `--limite 540`. Se ainda assim estourar, o OpenCode põe o comando em segundo plano e avisa quando ele terminar: espere esse aviso e não abra outra cópia do `esperar`.
- **Ler arquivos.** Onde a skill diz "com Read", use a ferramenta de leitura do OpenCode. Vale para os anexos do pedido.
- **Sem subagente, web nem outras skills.** Estão desligados para você. Investigação longa vai num brief para um worker.
- **Pastas e segredos.** Você lê e edita a pasta do projeto (o registro `.claude/orq` e as worktrees) e a da skill; fora delas é negado. `.env` e chaves são negados: não tente lê-los por outro caminho (`grep`, `cat`, `type`).
- **Modelo e modo de gasto.** Você abriu num modelo do OpenCode Go escolhido pelo app, sem `/model` nem troca de modo no meio. O modo de gasto da mensagem de abertura vale para os workers, como sempre.
- **Avisos.** O app digita os avisos ("Worker ... parou", "Decisão ... respondida", "Avisos da task ...") no seu campo quando você está parado e o campo está vazio. Trate-os como no Claude Code.
