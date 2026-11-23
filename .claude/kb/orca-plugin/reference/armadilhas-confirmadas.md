# Armadilhas do plugin do Orca

> Lista do que já morde quem escreve o plugin. Testes de 23/11/2026, Orca 1.4.271, API de plugin 1.10, Windows 11.
> **MCP Validated:** 2026-11-23
> **Fontes**: BRAINSTORM §5 e §6; DESIGN ("O que os testes do design provaram", Decisões 4, 7, 9, 10); `orq-probe`; documentação do Orca (`orca skills get orca-plugin-authoring`).

Coluna "Situação": **Testado** = ocorreu nos testes de 23/11/2026; **Só documentado** = vem da documentação do Orca, sem registro de teste nas fontes do projeto.

## Confirmadas em teste (23/11/2026)

A numeração não é contínua: as linhas 9 a 15 entraram depois, com o que o build confirmou.

| # | Armadilha | Sintoma | O que fazer | Situação |
|---|-----------|---------|-------------|----------|
| 1 | `orca` pelo nome dentro do worker | Abre o `Orca.exe` da pasta atual, que roda como Node (`ELECTRON_RUN_AS_NODE`) e tenta carregar o primeiro argumento como módulo: `Cannot find module ...orcastatus` | Caminho completo: pasta de `process.execPath` + `resources\bin\orca.exe` | Testado |
| 2 | `APPDATA` ausente no worker | O CLI não acha os dados do Orca | Passar `APPDATA` (e `USERPROFILE`, `LOCALAPPDATA`) ao processo filho | Testado |
| 3 | Comando de orquestração que depende de quem chama | `gate-list` sem `--run` falhou com `no_active_sender_terminal`; `status`, `run-list` e `inbox` funcionaram sem ele; `gate-list --run <id>` e `task-list --run <id>` funcionaram | Passar `--run <id>` nas leituras | Testado |
| 4 | `prompt` no `agent.launch` | A sessão abre vazia e continua vazia por mais de 1 minuto | `agent.launch` sem `prompt`, esperar, `terminal.sendText` | Testado; **doc. e teste divergem** |
| 5 | Hook acrescentado ao plugin de desenvolvimento | Nenhuma nova aprovação foi pedida | Não contar com o Orca para avisar o usuário de acesso novo; avisar ele | Testado |
| 6 | Pedir o documento antes dos dados | A captura dispara no pedido do documento e a foto sai vazia | Carregar dados do worker, depois `start()` | Testado |
| 7 | Alterar o documento pela aba | Só marca "não salvo" até Ctrl+S | Ação vai da aba ao worker, que grava | Testado |
| 9 | Acrescentar capacidade ao plugin de desenvolvimento | `dev load` volta `approval_required` com um código novo (ocorreu ao acrescentar `agent:launch`, `terminal:send` e `terminal:read`) | Mostrar a lista ao usuário e só então `--approve` | Testado |
| 10 | `plugin shot --act` com a janela visível | `invalid_argument`: "shot --act needs Orca's window hidden or minimized" | Esconder a janela; clique e digitação no quadro continuam sem teste | Testado |
| 11 | `plugin shot --theme` com a janela visível | Captura no tema atual: `themeApplied: false`, `themeReason` explica | Checar `themeApplied` antes de confiar na cor | Testado |
| 12 | `editor.open` | Aceita caminho relativo à raiz do workspace (`.claude/orq/quadro.orqboard` abriu) | Usar caminho relativo com o workspace principal do projeto | Testado no build |
| 13 | `orca plugin test` | Roda também os `*.test.mjs` que achar na pasta do plugin, além dos `*.test.ts` | Manter os testes do script junto do plugin, ou contar com isso | Testado no build |
| 14 | Worker `.ts` importando `.mjs` por caminho relativo | Funciona; `import.meta.url` aponta para a pasta de origem do plugin | Dá para achar arquivos do plugin a partir do worker | Testado no build |
| 15 | Atributo `hidden` num elemento com `display` definido no CSS | O elemento continua visível | `[hidden] { display: none !important; }` no estilo da aba | Testado no build |
| 16 | `terminal.sendText` com outro workspace em foco | Recusa com "terminal is outside the active worktree": o plugin só digita em terminais do workspace em foco | Conferir `workspace.readContext` antes; guardar o aviso como pendente e tentar de novo no evento `workspace.changed` | Testado no teste real |
| 17 | Título da tarefa despachada pela orquestração | `agents.list` devolve em `task.title` a primeira linha da tarefa do worker; uma etiqueta `[orq:<task>]` nessa linha chega inteira | Usar a etiqueta para ligar o worker à task | Testado no teste real |
| 18 | `agent.resume` de uma sessão que já tinha terminal | Abriu um segundo terminal na mesma sessão e devolveu `started: true`. Ocorreu uma vez, logo após recarregar o plugin; causa não reproduzida | Procurar a sessão por id e pelo terminal registrado, duas vezes, antes de retomar | Testado no teste real |
| 8 | Sessão aberta pelo plugin | Herda o modo de permissão padrão do usuário (hoje "bypass permissions"): quase nunca para pedindo permissão | O filtro de decisão do prompt é a barreira; dizer isso no README | Testado |

## Documentadas, sem registro de teste nas fontes

| # | Armadilha | Sintoma | O que fazer | Situação |
|---|-----------|---------|-------------|----------|
| 20 | Mudar comando ou atalho do plugin | Pede nova aprovação | Mostrar a lista ao usuário | Só documentado |
| 21 | Salvar o código do worker | Reinicia e perde a memória | Guardar em `orca.storage` | Só documentado |
| 22 | `export function activate` nomeado | Nunca é chamado | `export default function activate` | Só documentado |
| 23 | Hook que passa de 2 s ou lança erro | O Orca segue como se tivesse passado | Decidir antes de qualquer `await`; `onError: "deny"` se for trava | Só documentado |
| 24 | Parâmetro desconhecido em `host.call` | `invalid_params` | `host.has(metodo)` ou `api.minor` antes de usar método novo | Só documentado |
| 25 | Worker ocioso | Para e perde eventos | Item de barra de status mantém vivo; teste isso | Só documentado |
| 26 | Contar com o caminho do arquivo na aba | A aba nunca recebe caminho nem sistema de arquivos | O `.orqboard` guarda `projectId` e nome; o worker resolve o caminho | Só documentado |
| 27 | `approve` sem a opção ligada | Recusado | Ligar "Let coordinators approve worker permission prompts" | Só documentado |
| 28 | Hook `agent.tool.before` para observar | O Claude Code espera o plugin a cada ferramenta (custo não medido) | Usar `agent.tool.after`, que o Orca não espera | Só documentado; a escolha do `after` foi testada |

## Contradições entre as fontes

| Ponto | Fonte A | Fonte B | Vale |
|-------|---------|---------|------|
| Pedido inicial | `host-api.md`: `prompt` é enviado quando o agente está pronto | DESIGN: não chegou | O teste |
| Onde fica a última ferramenta | DESIGN, Decisão 3 (versão inicial): só na memória do worker | DESIGN, capacidades: `storage:own` guarda entre reinícios | Memória e `storage:own`; o DESIGN foi corrigido |
| `--prompt` de `approve` e `deny` | DESIGN, Padrão 5: variável `pedido` | `--help`: `approval_id` | O `--help` |

## Relacionados

- [reference/nao-testado.md](nao-testado.md)
- [concepts/cli-de-orquestracao.md](../concepts/cli-de-orquestracao.md)
