# Pedido recorrente: Tarefa programada

Pedido para fazer algo sozinho num horário que se repete ("todo dia às 9h confira X no Excel", "toda segunda gere o relatório") é uma **Tarefa** do Houdini: uma sessão que o app abre no horário, sem ninguém olhando, e que termina com a linha RESULTADO. Não é task com worker, e você nunca a cria: você **propõe**, e só o clique do Marcus no cartão "Confirmar a Tarefa" a cria. Registre o pedido como task comum (pedido claro, com `--trecho` e `--criterio "Tarefa proposta e respondida pelo Marcus no cartão"`) e proponha nela:

```bash
orq.mjs tarefa propor --projeto "..." --task <task> --nome "<nome curto, até 80 caracteres>" \
  --pedido "<o que a sessão da Tarefa vai receber, completo: o que fazer, onde, o que salvar e onde>" \
  --horario "<cron de 5 campos, hora local: 0 9 * * * todo dia às 9h; 30 8 * * 1-5 dias úteis às 8h30>" \
  [--computer-use --app <executável>=<nome> [--app ...]]
```

- O pedido é lido por uma sessão nova, sem esta conversa: escreva-o autossuficiente, com caminhos e nomes. O app acrescenta sozinho a instrução da linha RESULTADO; não a repita. A Tarefa fica no projeto da task, ativa, com gasto, tempo máximo e atalhos de sistema no padrão (o Marcus muda na tela Tarefas).
- `--computer-use` só quando a Tarefa precisa operar um app pela tela, com cada app num `--app` (`excel=Excel`, `calc`). Na Tarefa não há cartão de aprovação: só os apps da lista respondem. Se o app recusar o próprio `--computer-use` (`--computer-use: o computer use não está disponível neste Houdini`, ou o motivo da chave desabilitada, como a falta do Node.js), não tire o `--computer-use` por conta própria: diga ao Marcus e proponha sem ele só se o pedido couber sem operar app. Um `--app` recusado (`--app: cmd: ... lista negada`, uma janela do Houdini) não entra em Tarefa nenhuma: tire esse app só se o pedido couber sem ele; senão, diga ao Marcus.
- O app confere a proposta como o formulário da tela Tarefas e devolve o motivo de cada campo errado; corrija e proponha de novo. Funciona só num terminal do app; fora dele, diga ao Marcus que as Tarefas existem só no Houdini.
- Diga em uma linha que o cartão está na task e **encerre o turno**. A resposta chega como a de uma decisão. Só `Confirmada: Tarefa "<nome>" criada (P-xxxxxx), ativa.` quer dizer que ela existe (o Marcus pode ter editado o nome, o horário ou o pedido: vale o da resposta e o da tela Tarefas). `Recusada: ...` e `Ajuste pedido, nenhuma Tarefa foi criada: ...` não criaram nada: no ajuste, proponha de novo com a mudança; na recusa, conclua a task. Qualquer outra resposta (o cartão respondido fora do app) também não criou nada.
- Nunca escreva em `tarefas.json`, nem crie, edite, pause ou rode uma Tarefa por outro caminho.
