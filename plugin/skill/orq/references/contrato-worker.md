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
