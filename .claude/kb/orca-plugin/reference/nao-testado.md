# O que ainda não foi testado

> Tudo aqui é hipótese até alguém rodar. Estado em 23/11/2026, Orca 1.4.271.
> **MCP Validated:** 2026-11-23
> **Fontes**: BRAINSTORM §5 ("Não testado"); DESIGN ("Riscos e pontos ainda não testados", Decisões 4, 9, 10); documentação do Orca.

| Ponto | Por que importa | Quando resolver | Como testar |
|-------|-----------------|-----------------|-------------|
| `orchestration approve` e `deny` pelo plugin (premissa A-002) | Nível 2 da Decisão 10; sem ele, só "ver o pedido e ir ao terminal" | Passo 0 do Build | Orquestração descartável, worker travado, opção do Orca ligada, worker do plugin lendo o id do pedido e se identificando |
| `reply` e `gate-resolve` pelo plugin | Caminho descartado na Decisão 4 por ser frágil | Só se a Decisão 4 mudar | Orquestração descartável |
| Codex e Antigravity: estado e atividade (A-005) | A lista "Agentes agora" mostra só estado para eles | Build, com uma sessão de cada | `agents.list` e hook `agent.tool.after` |
| Distinguir `blocked` de `waiting` (A-006) | O cartão "travado em permissão" depende disso | Build | Provocar um pedido de permissão e um fim de turno |
| Subagentes dentro de um agente | Detalhe de subagentes ficou fora do MVP | Depois do MVP | Agente que dispare subagente, olhar o hook |
| Mensagem digitada com o orquestrador no meio de um turno | Aviso de decisão pode chegar com ele trabalhando | AT-008 | Digitar durante um turno; esperado: entra na fila do Claude Code |
| Vigiar pastas no Windows | O worker precisa ver `decisoes/` novas | Build | Reforço previsto: revarrer a cada mudança de estado e ao abrir o quadro |
| Item de barra de status mantendo o worker vivo | Base da Decisão 9 | Build | Habilitar o plugin e deixá-lo ocioso; conferir se os eventos continuam chegando |
| Eventos (`agent.status.changed`, `workspace.changed`) | O plugin de teste só usou retrato e hook | Build | `orca plugin dev emit` e uma sessão real |
| `terminal.focus` e `workspace.open` | Botão "Ir para o terminal" | Build | Chamar com um `terminalId` real |
| `statusBar.update` | Contador "2 esperando" | Build | `plugin shot --status-bar` |
| Clique e digitação no quadro | O Orca só simula com a janela escondida | Build | `plugin shot --editor --act` |
| Plugin se identificar como terminal ao CLI (`--from`) | Alternativa a `--run` | Só se precisar | Não planejado |
| Mudança da API de plugin | Risco permanente | A cada atualização do Orca | Fixar `engines.orca` e rodar `plugin test`, `check`, `validate` |
| Orquestrador descumprir o prompt | Trava é de prompt, não técnica | AT-004 a AT-007 | Teste de aceite e revisão do registro |

## Regra

Ao testar um item, mova-o para `armadilhas-confirmadas.md` (se mordeu) ou para o conceito certo (se funcionou), com data e versão do Orca.

## Relacionados

- [reference/armadilhas-confirmadas.md](armadilhas-confirmadas.md)
- [concepts/cli-de-orquestracao.md](../concepts/cli-de-orquestracao.md)
