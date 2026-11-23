# O CLI de orquestração visto de dentro do worker

> **Propósito**: o que muda ao chamar `orca orchestration ...` de um worker de plugin em vez de um terminal.
> **Confiança**: 0.85
> **MCP Validated:** 2026-11-23
> **Fontes**: BRAINSTORM §5 e §6; DESIGN (Decisões 4, 5, 10; Padrão 5); `orq-probe/src/worker.ts`; `orca skills get orchestration`; `orca orchestration <comando> --help` (approve, deny, gate-list, inbox, run-list).

## Visão geral

A API de plugin não cobre perguntas, respostas e permissões da orquestração; isso só existe no CLI. A documentação de autoria de plugins não descreve chamar o CLI de um worker (BRAINSTORM: "caminho não documentado para plugins"). Tudo abaixo vem do teste de 23/11/2026, não de documentação.

## O que funcionou (testado 23/11/2026)

O worker rodou leituras e obteve status, runs, caixa de mensagens, decisões e tarefas:

| Comando (sempre com `--environment local --json`) | Observação |
|---------|------------|
| `status` | Sem identificação |
| `orchestration run-list --limit 5` | Lista runs; não tem opção `--run` |
| `orchestration gate-list --run <id>` | Decisões de um run |
| `orchestration task-list --run <id>` | Tarefas de um run (pelo código do plugin de teste) |
| `orchestration inbox --limit 5` | O plugin de teste o chamou sem `--run`; o `--help` diz que assim lista todas as caixas, mas o resumo do teste diz que comando sem `--run` falha. Não se sabe qual dos dois vale para `inbox`: passe `--run` |

## Três ajustes obrigatórios

| Problema | Correção | Situação |
|----------|----------|----------|
| `orca` pelo nome abre o executável errado | Caminho completo: pasta de `process.execPath` + `resources\bin\orca.exe` | Testado |
| `APPDATA` ausente no ambiente do worker | Passar `APPDATA` (e `USERPROFILE`, `LOCALAPPDATA`) ao processo filho | Testado |
| Sem identificação, falha com `no_active_sender_terminal` | Leituras passam `--run <id>` | Testado |

Padrão completo: [chamar-cli-no-worker](../patterns/chamar-cli-no-worker.md).

## Identificação

O CLI escopa por quem chama. `gate-list` diz: "`--run` inspects a named Run without binding; otherwise gates are scoped to the caller". Um worker de plugin não é terminal de ninguém, então depende de `--run`.

| Flag | Onde existe | Situação |
|------|-------------|----------|
| `--run <run_id>` | `gate-list`, `task-list` (testado); `inbox` (só documentado) | Testado / Só documentado |
| `--from <handle>` | `gate-list`, `approve`, `deny` | Só documentado; plugin se identificar como terminal não foi testado |
| `--terminal <handle>` | `inbox` | Só documentado |

## Permissões: approve e deny (não testado)

```text
orca orchestration approve --dispatch <id> --prompt <approval_id> --reason <texto> [--from <handle>]
orca orchestration deny    --dispatch <id> --prompt <approval_id> --reason <texto> [--from <handle>]
```

- `--prompt` recebe o **id do pedido de aprovação**, que vem na escalação que relatou o pedido; não é um texto.
- `approve` é recusado a menos que o usuário ligue "Let coordinators approve worker permission prompts" nas configurações do Orca, na máquina do worker.
- Escolhe só "permitir uma vez" ou "recusar uma vez", nunca regra permanente. O usuário continua vendo Permitir e Negar; a primeira resposta vale.
- Pedido que o agente só deixa uma pessoa aprovar é recusado e fica com o usuário.
- Efeito colateral aceito pelo Marcus em 23/11/2026: com a opção ligada, o agente coordenador também pode aprovar sozinho. A trava é só o prompt (BRAINSTORM, decisão 9).
- Vale só para workers da orquestração; sessão aberta direto pelo usuário não tem esse comando.

Nada disso foi executado: exige criar uma orquestração de teste.

## Como o plugin entra na conversa

O orquestrador e os workers conversam pela orquestração nativa (`worker-start`, `ask`, `reply`, `send`). O plugin não intermedeia: lê o que precisa e grava arquivos (DESIGN, Decisão 5). A skill `orchestration` manda não fazer polling nem scripts de vigia; um `check` simples consome a correspondência, então o plugin não deve usá-lo. `inbox` é a leitura segura (documentado).

## Erros comuns

### Errado

```ts
execFile('orca', ['orchestration', 'gate-list', '--json'])   // exe errado, sem APPDATA, sem --run
```

### Certo

```ts
orcaCli(['orchestration', 'gate-list', '--environment', 'local', '--run', runId, '--json'])
```

## Relacionados

- [chamar-cli-no-worker](../patterns/chamar-cli-no-worker.md)
- [perfis-e-aprovacao](perfis-e-aprovacao.md)
