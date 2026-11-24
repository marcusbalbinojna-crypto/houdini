# Contrato do worker

> Como escrever o brief de um worker e como ler o que ele devolve. Adaptado da skill alethe-orchestrate (Kc1t/alethe-orchestrate-skill, licença MIT).

Um brief vago é a parte mais cara da orquestração: o worker gasta o turno inteiro numa direção errada e a repetição paga de novo. O worker não leu a sua conversa nem os documentos que você leu; ele sabe só o que o brief diz.

## Antes de enviar: dê nota ao brief

| Parte | Nota |
|---|---|
| Objetivo | 0 ausente, 1 vago, 2 claro, 3 claro e testável |
| Resultado esperado | 0 ausente, 1 vago, 2 claro, 3 checável por um comando ou por um diff |
| Escopo | 0 nenhum, 1 uma direção, 2 os caminhos que ele possui e os que não pode tocar |
| Restrições | 0 nenhuma, 1 algumas, 2 as regras do projeto e os limites que se aplicam |

Abaixo de 7, leia mais ou suba a dúvida ao Marcus antes de iniciar o worker.

## O brief, nesta ordem

0. A primeira linha é a etiqueta e um título curto: `[orq:<id da task>] <o que este worker faz>`. O quadro usa a etiqueta para mostrar o worker embaixo da task. No app Orquestrador, grave o brief inteiro num arquivo (`.claude/orq/tasks/<task>/brief-<nome>.md`) e passe o caminho em `orq.mjs worker abrir --brief`: o worker recebe só "leia o brief em ... e execute".
1. Uma linha dizendo onde esta unidade se encaixa na task.
2. O objetivo e a definição de pronto, escritos como checagens que passam ou falham.
3. Os caminhos que o worker possui e o que ele deve deixar intocado. Para worker de leitura, diga "somente leitura".
4. Decisões e interfaces de etapas anteriores que ele não descobre sozinho. Aponte para arquivos em vez de colar conteúdo.
5. Como você resolveu qualquer ambiguidade que notou no pedido.
6. As checagens a rodar, com os comandos exatos.
7. As regras fixas abaixo, copiadas no fim de todo brief.

Um brief descreve uma unidade, não a história da sessão.

### Regras fixas de todo brief

```text
- Não delegue, não inicie outros agentes.
- Não faça commit fora da sua branch, push, merge, deploy nem migration. Se a tarefa parecer exigir, pare e pergunte.
- Se faltar informação para decidir algo que muda a entrega, pergunte ao orquestrador em vez de supor.
- Termine com duas linhas:
  STATUS: DONE | DONE_WITH_CONCERNS | BLOCKED | NEEDS_CONTEXT
  SUMMARY: <uma linha com o que foi feito, os arquivos alterados e as checagens que rodou>
```

## Modelo e effort do worker

No app, todo worker do Claude abre com `--modelo`, `--effort` e `--motivo-modelo`. Não há tabela: escolha pelo trabalho que o brief pede, na hora, e escreva o porquê numa linha que o Marcus lê no painel da task e no node do Fluxo, no formato "<por que este modelo>; <por que este effort>" (até 300 caracteres, sem quebra de linha). O motivo explica os dois, não só o modelo. Motivo genérico ("padrão", "melhor modelo") não serve: diga o trabalho.

Critério por tipo de trabalho, como ponto de partida:

- **Escrever código de entrega ou rodar `/workflow:build`**: `claude-opus-5-5`, effort `high`. É regra do Marcus; sair dela só com o motivo dizendo por quê. Suba para `xhigh` em unidade de risco ou depois de uma entrega devolvida.
- **Julgamento sobre o material**: documento SDD (brainstorm, define, design, slice), revisor, avaliador, leitor de premissa. `claude-opus-5-5`, effort `high`: o erro aqui só aparece depois que outros já dependem dele.
- **Levantar fatos com fonte**: leitor do `planejar-grande`, mapear uma área no `explorar-antes`, ler logs. `claude-sonnet-5-5`, effort `medium`. Use `claude-haiku-5-5` com effort `low` quando é volume grande e mecânico (listar, contar, extrair um campo) e a sua conferência pega o erro.
- **Trabalho mecânico em código com padrão dado e checagem que pega erro**: o mesmo ajuste em vários arquivos, testes num padrão que já existe. `claude-sonnet-5-5`, effort `medium`.
- **`claude-fable-5-2`, quando for necessário**: o problema já derrubou um worker no Opus 5.5 (entrega devolvida pelo mesmo motivo duas vezes), ou a revisão final de uma unidade de risco. O motivo diz qual dos dois.

Subir o effort (`xhigh`, `max`) é a primeira alavanca antes de trocar de modelo; o motivo diz o que pediu mais.

O que o modelo do worker não controla:

- `/workflow:build` pode fixar o Opus 5.5 pelo cabeçalho do comando, e subagentes com `model` no cabeçalho rodam no modelo deles (`define-agent`, `brainstorm-agent`, `iterate-agent`, `ship-agent` em `sonnet`; `design-agent` em `opus`). O node mostra o modelo da sessão do worker, não o dos subagentes. Não abra um worker barato esperando que um comando do workflow rode barato.
- Se o worker encerrar logo depois de abrir com erro do Claude Code sobre modelo ou effort (combinação não aceita), abra de novo com outro nível ou modelo e grave uma nota com o que falhou.

Não passe nenhum dos três ao Codex (`--agente codex`): o app recusa, e o Codex fica no padrão dele nesta etapa. Fora do app (orquestração do Orca) não há escolha de modelo; se a quebra sugeria um, registre na nota do worker que a sugestão não pôde ser seguida.

## Ler a entrega

| STATUS | O que fazer |
|---|---|
| `DONE` | Conferir o diff e rodar as checagens. Só então registrar a entrega |
| `DONE_WITH_CONCERNS` | Ler as ressalvas antes do diff; cada uma vira correção, pergunta ou nota no registro |
| `BLOCKED` | É uma pergunta de volta: aplique o filtro de decisão. Mude o contexto, o escopo ou o agente antes de reenviar |
| `NEEDS_CONTEXT` | Grave a informação que faltava num arquivo da task e aponte o próximo brief para ele. Não reenvie o mesmo brief |

Registre com `orq.mjs evento --task <task> --tipo worker-entrega --resumo "..." --status <STATUS>`. No app, acrescente `--workerApp <W>` (o id que `worker abrir` devolveu), para a entrega ir para o worker certo no quadro e no fluxo.

No app, `orq.mjs worker esperar --id <W>` devolve o `STATUS` dentro da `ultimaMensagem`, inteira. Se vier `esgotou: true`, o worker ainda trabalha: espere de novo ou leia depois.

## Conferir o trabalho de quem escreveu

- Confira o repositório, não o relato. O resumo e o status são afirmações do worker.
- Leia primeiro as mudanças em testes. Um teste que ficou verde porque foi enfraquecido é uma falha.
- Checagens passando são necessárias, não suficientes.
- Peça retrabalho pelo que falta: o achado e o comportamento esperado, não a tarefa inteira de novo.
- Quem integra é você. O worker não faz merge.

## Brief de revisor ou avaliador

Entregue o pedido, o relato do autor e o diff por caminho. Peça, nesta ordem:

1. Conformidade com o pedido: o que falta, o que sobra, o que foi mal entendido. "Não dá para verificar pelo diff" é resposta válida; palpite não é.
2. Qualidade: cada achado com arquivo e linha, um cenário de falha e a gravidade.
3. O fecho obrigatório:

```text
VERDICT: PASS | FAIL | NOT_PROVEN
NOT CHECKED: <critérios que ninguém demonstrou, ou nada>
```

`PASS` exige cada critério demonstrado e nada sem checar. `FAIL` significa que uma falha foi mostrada. `NOT_PROVEN` significa que falta evidência: rode a checagem que faltou antes de corrigir qualquer coisa.

O revisor roda em sessão nova, nunca retomando a do autor: quem escreveu tende a aprovar o que escreveu. Depois de uma correção, a nova revisão olha só o diff da correção e marca cada achado anterior como resolvido ou não.
